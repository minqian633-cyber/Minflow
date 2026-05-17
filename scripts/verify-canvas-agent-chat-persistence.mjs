import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const repoRoot = process.cwd();
const MAX_MESSAGES = 200;
const MAX_CONTENT_LENGTH = 12_000;
const MAX_TASK_REFS = 4;

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertSafeProjectId(projectId) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(projectId) ||
    projectId.includes("..") ||
    projectId.includes("/") ||
    projectId.includes("\\")
  ) {
    throw new Error("Invalid canvas project id.");
  }

  return projectId;
}

function sanitizeText(value, limit) {
  if (typeof value !== "string") return "";
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .slice(0, limit);
}

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return [];

  return messages
    .map((message, index) => {
      if (!message || typeof message !== "object") return null;
      if (!["user", "assistant", "system"].includes(message.role)) return null;

      const attachments = Array.isArray(message.attachments)
        ? message.attachments
            .map((attachment) => {
              if (!attachment || typeof attachment !== "object") return null;
              if (attachment.type !== "image" && attachment.type !== "skill") return null;

              const imageUrl = typeof attachment.imageUrl === "string" ? attachment.imageUrl.trim() : "";
              return {
                id: sanitizeText(attachment.id, 240) || `attachment_${index}`,
                type: attachment.type,
                label: sanitizeText(attachment.label, 240) || "Attachment",
                ...(
                  imageUrl && !imageUrl.toLowerCase().startsWith("blob:") && !imageUrl.toLowerCase().startsWith("data:image/")
                    ? { imageUrl }
                    : {}
                ),
              };
            })
            .filter(Boolean)
        : [];
      const visualBriefTaskRefs = Array.isArray(message.visualBriefTaskRefs)
        ? message.visualBriefTaskRefs
            .map((taskRef) => {
              if (!taskRef || typeof taskRef !== "object") return null;
              if (
                !["visual_brief_generate", "visual_brief_correction", "visual_brief_continuation"].includes(taskRef.intent) ||
                !["scheduled", "running", "completed", "failed"].includes(taskRef.status)
              ) {
                return null;
              }

              return {
                taskId: sanitizeText(taskRef.taskId, 240),
                userMessageId: sanitizeText(taskRef.userMessageId, 240),
                intent: taskRef.intent,
                status: taskRef.status,
                originalUserMessage: sanitizeText(taskRef.originalUserMessage, MAX_CONTENT_LENGTH),
                finalImagePrompt: sanitizeText(taskRef.finalImagePrompt, MAX_CONTENT_LENGTH),
                sourceReferenceNodeIds: Array.isArray(taskRef.sourceReferenceNodeIds)
                  ? taskRef.sourceReferenceNodeIds.map((nodeId) => sanitizeText(nodeId, 240)).filter(Boolean)
                  : [],
                generatedNodeIds: Array.isArray(taskRef.generatedNodeIds)
                  ? taskRef.generatedNodeIds.map((nodeId) => sanitizeText(nodeId, 240)).filter(Boolean)
                  : [],
                primaryGeneratedNodeId: sanitizeText(taskRef.primaryGeneratedNodeId, 240),
                createdAt: typeof taskRef.createdAt === "string" ? taskRef.createdAt : "2026-01-01T00:00:00.000Z",
              };
            })
            .filter(Boolean)
            .slice(-MAX_TASK_REFS)
        : [];

      return {
        id: sanitizeText(message.id, 240) || `message_${index}`,
        role: message.role,
        content: sanitizeText(message.content, MAX_CONTENT_LENGTH),
        createdAt: typeof message.createdAt === "string" ? message.createdAt : "2026-01-01T00:00:00.000Z",
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(visualBriefTaskRefs.length > 0 ? { visualBriefTaskRefs } : {}),
      };
    })
    .filter(Boolean)
    .slice(-MAX_MESSAGES);
}

async function writeAgentChat(projectsDir, projectId, messages) {
  const safeProjectId = assertSafeProjectId(projectId);
  await mkdir(projectsDir, { recursive: true });
  const filePath = path.join(projectsDir, `${safeProjectId}.agent-chat.json`);
  const tempPath = path.join(projectsDir, `${safeProjectId}.agent-chat.${process.pid}.${Date.now()}.tmp`);
  const agentChat = {
    version: 1,
    projectId: safeProjectId,
    updatedAt: "2026-01-01T00:00:00.000Z",
    messages: sanitizeMessages(messages),
  };

  await writeFile(tempPath, `${JSON.stringify(agentChat, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
  return agentChat;
}

async function readAgentChat(projectsDir, projectId) {
  const safeProjectId = assertSafeProjectId(projectId);
  const raw = await readFile(path.join(projectsDir, `${safeProjectId}.agent-chat.json`), "utf8");
  return JSON.parse(raw);
}

const storeSource = readSource("src/lib/canvas-project-agent-chat-store.ts");
const projectStoreSource = readSource("src/lib/canvas-project-store.ts");
const routeSource = readSource("src/app/api/canvas-projects/[projectId]/agent-chat/route.ts");
const itemRouteSource = readSource("src/app/api/canvas-projects/[projectId]/route.ts");
const projectStorageSource = readSource("src/components/workflow/project-storage.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const hookSource = readSource("src/components/workflow/agent/use-workflow-agent.ts");

assertIncludes(storeSource, "sanitizeCanvasProjectAgentMessages", "agent chat sanitizer");
assertIncludes(storeSource, "MAX_AGENT_CHAT_MESSAGES = 200", "agent chat message cap");
assertIncludes(storeSource, "MAX_AGENT_CHAT_MESSAGE_CONTENT_LENGTH = 12_000", "agent chat content cap");
assertIncludes(storeSource, ".agent-chat.json", "agent chat file suffix");
assertIncludes(storeSource, "chatWriteQueues", "agent chat per-project write queue");
assertIncludes(storeSource, "renameAgentChatFileWithRetry", "agent chat atomic rename retry");
assertIncludes(storeSource, "sanitizeVisualBriefTaskRef", "agent chat visual brief task sanitizer");
assertIncludes(storeSource, "visualBriefTaskRefs", "agent chat visual brief task refs");
assertIncludes(projectStoreSource, "entry.name.endsWith(\".agent-chat.json\")", "project list skips chat files");
assertIncludes(routeSource, "readCanvasProjectAgentChatFile", "agent chat read API");
assertIncludes(routeSource, "writeCanvasProjectAgentChatFile", "agent chat save API");
assertIncludes(itemRouteSource, "deleteCanvasProjectAgentChatFile", "project delete removes agent chat");
assertIncludes(projectStorageSource, "readProjectAgentMessagesFromServer", "client agent chat read helper");
assertIncludes(projectStorageSource, "saveProjectAgentMessagesToServer", "client agent chat save helper");
assertIncludes(workflowCanvasSource, "projectId,", "canvas passes project id to agent");
assertIncludes(hookSource, "loadedAgentChatProjectId", "agent chat load guard");
assertIncludes(hookSource, "messages.length === 0", "agent chat empty initial save guard");
assertIncludes(hookSource, "saveProjectAgentMessagesToServer", "agent chat save effect");

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "minflow-agent-chat-"));
const projectsDir = path.join(tempRoot, "projects");

try {
  const projectId = "project_agent_chat_verify";
  assert.throws(() => assertSafeProjectId("../bad"), /Invalid canvas project id/);

  const oversizedMessages = Array.from({ length: 205 }, (_, index) => ({
    id: `message_${index}`,
    role: index % 2 === 0 ? "user" : "assistant",
    content: index === 204 ? "这是一段很长的内容。".repeat(1_500) : `message ${index}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    attachments: [
      {
        id: `image_${index}`,
        type: "image",
        label: "Image",
        imageUrl: index === 204 ? "blob:http://localhost/example" : "https://example.com/image.png",
      },
      {
        id: `data_${index}`,
        type: "image",
        label: "Data image",
        imageUrl: "data:image/png;base64,AAAA",
      },
    ],
    ...(index === 204
      ? {
          visualBriefTaskRefs: [
            {
              taskId: "visual_brief_task_verify",
              userMessageId: "message_203",
              intent: "visual_brief_continuation",
              status: "completed",
              originalUserMessage: "按最后一次要求重新生成",
              finalImagePrompt: "保持图1产品造型，复用图2构图。",
              sourceReferenceNodeIds: ["source_1", "source_2"],
              generatedNodeIds: ["generated_1", "generated_2"],
              primaryGeneratedNodeId: "generated_1",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        }
      : {}),
  }));

  const written = await writeAgentChat(projectsDir, projectId, oversizedMessages);
  assert.equal(written.messages.length, MAX_MESSAGES);
  assert.equal(written.messages.at(-1).content.length, MAX_CONTENT_LENGTH);
  assert.equal(written.messages.at(-1).attachments[0].imageUrl, undefined);
  assert.equal(written.messages.at(-1).attachments[1].imageUrl, undefined);
  assert.equal(written.messages.at(-1).visualBriefTaskRefs[0].taskId, "visual_brief_task_verify");
  assert.deepEqual(written.messages.at(-1).visualBriefTaskRefs[0].generatedNodeIds, ["generated_1", "generated_2"]);

  const readBack = await readAgentChat(projectsDir, projectId);
  assert.equal(readBack.projectId, projectId);
  assert.equal(readBack.messages.length, MAX_MESSAGES);

  await writeFile(path.join(projectsDir, `${projectId}.json`), "{}\n", "utf8");
  const entries = await readdir(projectsDir);
  assert(entries.includes(`${projectId}.json`));
  assert(entries.includes(`${projectId}.agent-chat.json`));

  await rm(path.join(projectsDir, `${projectId}.agent-chat.json`), { force: true });
  assert(!existsSync(path.join(projectsDir, `${projectId}.agent-chat.json`)));
  assert(existsSync(path.join(projectsDir, `${projectId}.json`)));

  console.log("Canvas agent chat persistence verification passed.");
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
