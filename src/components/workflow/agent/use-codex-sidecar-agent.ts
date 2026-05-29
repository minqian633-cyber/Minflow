"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CodexSidecarEventEnvelope,
  CodexSidecarGeneratedImageEvent,
  CodexSidecarInfo,
  CodexSidecarStatus,
} from "@/lib/codex-sidecar/codex-events";
import type { CodexSidecarChatFile, CodexSidecarChatSession } from "@/lib/codex-sidecar/codex-chat-store";
import { createEmptyAgentChatSession, deriveAgentChatSessionTitle } from "@/lib/workflow-agent/agent-chat-sessions";
import type { AgentMessage } from "@/lib/workflow-agent/agent-types";
import { getWorkflowAsset } from "../workflow-storage";

type SendOptions = {
  requestMessage?: string;
  attachments?: AgentMessage["attachments"];
};

type CodexReferenceImagePayload = {
  id: string;
  label: string;
  dataUrl?: string;
  imageUrl?: string;
};

type CodexSidecarState = {
  activeSessionId: string;
  sessions: CodexSidecarChatSession[];
  messages: AgentMessage[];
};

type UseCodexSidecarAgentOptions = {
  projectId?: string;
  enabled: boolean;
  onImageGenerated?: (event: CodexSidecarGeneratedImageEvent) => Promise<CodexGeneratedImagePlacement | void> | CodexGeneratedImagePlacement | void;
};

type CodexGeneratedImagePlacement = {
  imageUrl?: string;
  imageName?: string;
  nodeId?: string;
  artifactId?: string;
};

const SAVE_DEBOUNCE_MS = 350;
const POLL_INTERVAL_MS = 500;
const MAX_CODEX_REFERENCE_IMAGES = 6;
const CODEX_IMAGE_GENERATING_TEXT = "\n\n正在生成图片...";

function projectKey(projectId?: string) {
  return projectId?.trim() || "global";
}

function createMessageId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function createEmptyCodexSession(): CodexSidecarChatSession {
  return createEmptyAgentChatSession();
}

function createEmptyState(): CodexSidecarState {
  const session = createEmptyCodexSession();
  return {
    activeSessionId: session.id,
    sessions: [session],
    messages: [],
  };
}

function isLegacyRuntimeErrorMessage(message: AgentMessage) {
  return message.role === "assistant" && message.content.trim() === "registry.latestEventId is not a function" && !message.attachments?.length;
}

function normalizeMessages(messages: AgentMessage[]) {
  return messages.filter((message) => !isLegacyRuntimeErrorMessage(message));
}

function normalizeState(value: unknown): CodexSidecarState {
  const candidate = value && typeof value === "object" ? (value as Partial<CodexSidecarChatFile>) : {};
  const sessions = Array.isArray(candidate.sessions)
    ? candidate.sessions.map((session) => ({ ...session, messages: normalizeMessages(session.messages) }))
    : [];
  if (sessions.length === 0) return createEmptyState();
  const activeSession =
    sessions.find((session) => session.id === candidate.activeSessionId) ??
    sessions.find((session) => session.messages.length > 0) ??
    sessions[0];
  return {
    activeSessionId: activeSession.id,
    sessions,
    messages: activeSession.messages,
  };
}

function syncActiveSession(state: CodexSidecarState, messages: AgentMessage[], patch?: Partial<CodexSidecarChatSession>): CodexSidecarState {
  return {
    ...state,
    messages,
    sessions: state.sessions.map((session) =>
      session.id === state.activeSessionId
        ? {
            ...session,
            ...patch,
            title: deriveAgentChatSessionTitle(messages, session.title || "New session"),
            updatedAt: new Date().toISOString(),
            messages,
          }
        : session
    ),
  };
}

function appendAssistantText(messages: AgentMessage[], text: string) {
  if (!text) return messages;
  const next = [...messages];
  for (let index = next.length - 1; index >= 0; index -= 1) {
    const message = next[index];
    if (message.role === "assistant") {
      const baseContent = text.startsWith("\n\nCodex") ? removeCodexImageGeneratingText(message.content) : message.content;
      next[index] = { ...message, content: `${baseContent}${text}` };
      return next;
    }
  }
  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: text,
    createdAt: new Date().toISOString(),
  });
  return next;
}

function removeCodexImageGeneratingText(content: string) {
  return content.split(CODEX_IMAGE_GENERATING_TEXT).join("");
}

function appendAssistantImageGenerationStarted(messages: AgentMessage[]) {
  const next = [...messages];
  for (let index = next.length - 1; index >= 0; index -= 1) {
    const message = next[index];
    if (message.role !== "assistant") continue;
    if (message.content.includes(CODEX_IMAGE_GENERATING_TEXT)) return messages;
    next[index] = { ...message, content: `${message.content}${CODEX_IMAGE_GENERATING_TEXT}` };
    return next;
  }
  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: CODEX_IMAGE_GENERATING_TEXT.trim(),
    createdAt: new Date().toISOString(),
  });
  return next;
}

function codexImageAttachmentId(eventId: number) {
  return `codex_image_event_${eventId}`;
}

function hasCodexImageAttachment(messages: AgentMessage[], eventId: number) {
  const attachmentId = codexImageAttachmentId(eventId);
  return messages.some((message) => message.attachments?.some((attachment) => attachment.id === attachmentId));
}

function appendAssistantGeneratedImage(messages: AgentMessage[], eventId: number, placement?: CodexGeneratedImagePlacement | void) {
  const text = "\n\n已把 Codex 生成的图片放到画布。";
  const attachment = placement?.imageUrl
    ? {
        id: codexImageAttachmentId(eventId),
        type: "image" as const,
        label: placement.imageName || "Codex 生成图",
        imageUrl: placement.imageUrl,
        ...(placement.artifactId ? { artifactId: placement.artifactId } : {}),
        ...(placement.nodeId ? { nodeId: placement.nodeId } : {}),
      }
    : null;
  const next = [...messages];

  for (let index = next.length - 1; index >= 0; index -= 1) {
    const message = next[index];
    if (message.role !== "assistant") continue;
    const attachments = attachment ? [...(message.attachments ?? []), attachment] : message.attachments;
    next[index] = {
      ...message,
      content: `${removeCodexImageGeneratingText(message.content)}${text}`,
      ...(attachments?.length ? { attachments } : {}),
    };
    return next;
  }

  next.push({
    id: createMessageId("codex_assistant_message"),
    role: "assistant",
    content: text.trim(),
    createdAt: new Date().toISOString(),
    ...(attachment ? { attachments: [attachment] } : {}),
  });
  return next;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read Codex reference image."));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Failed to read Codex reference image."));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(blob);
  });
}

async function imageAttachmentToCodexReference(
  attachment: NonNullable<AgentMessage["attachments"]>[number]
): Promise<CodexReferenceImagePayload | null> {
  if (attachment.type !== "image") return null;
  const imageUrl = attachment.imageUrl?.trim() ?? "";
  const artifactId = attachment.artifactId?.trim() ?? "";
  if (!imageUrl && !artifactId) return null;
  if (imageUrl.startsWith("/api/asset-media/") || imageUrl.startsWith("/api/history-media/")) {
    return {
      id: attachment.id,
      label: attachment.label || "Image",
      imageUrl,
    } satisfies CodexReferenceImagePayload;
  }
  const dataUrl = imageUrl
    ? imageUrl.startsWith("data:image/")
      ? imageUrl
      : await fetch(imageUrl)
          .then((response) => {
            if (!response.ok) throw new Error("Failed to read Codex reference image.");
            return response.blob();
          })
          .then(blobToDataUrl)
    : await getWorkflowAsset(artifactId).then((asset) => {
        if (!asset?.blob || asset.kind !== "image") throw new Error("Failed to read Codex reference image.");
        return blobToDataUrl(asset.blob);
      });
  if (!dataUrl.startsWith("data:image/")) return null;
  return {
    id: attachment.id,
    label: attachment.label || "Image",
    dataUrl,
  } satisfies CodexReferenceImagePayload;
}

async function prepareCodexReferenceImages(attachments?: AgentMessage["attachments"]) {
  const imageAttachments = (attachments ?? []).filter((attachment) => attachment.type === "image").slice(0, MAX_CODEX_REFERENCE_IMAGES);
  const references = await Promise.all(imageAttachments.map(imageAttachmentToCodexReference));
  const preparedReferences = references.filter((reference): reference is CodexReferenceImagePayload => Boolean(reference));
  if (imageAttachments.length > 0 && preparedReferences.length === 0) {
    throw new Error("引用图片没有可读取的本地图片地址，请重新把图片复制或拖动到画布后再试。");
  }
  return preparedReferences;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : `Request failed: ${response.status}`;
    throw new Error(message);
  }
  return payload as T;
}

export function useCodexSidecarAgent({ projectId, enabled, onImageGenerated }: UseCodexSidecarAgentOptions) {
  const effectiveProjectId = useMemo(() => projectKey(projectId), [projectId]);
  const [chat, setChat] = useState<CodexSidecarState>(() => createEmptyState());
  const [loadedProjectId, setLoadedProjectId] = useState("");
  const [info, setInfo] = useState<CodexSidecarInfo | null>(null);
  const [status, setStatus] = useState<CodexSidecarStatus>("idle");
  const [isDetecting, setIsDetecting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef(0);
  const startKeyRef = useRef("");
  const autoDetectKeyRef = useRef("");
  const onImageGeneratedRef = useRef(onImageGenerated);
  const handledImageEventIdsRef = useRef(new Set<number>());
  const chatRef = useRef(chat);

  useEffect(() => {
    onImageGeneratedRef.current = onImageGenerated;
  }, [onImageGenerated]);

  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);

  const activeSession = useMemo(
    () => chat.sessions.find((session) => session.id === chat.activeSessionId) ?? chat.sessions[0],
    [chat.activeSessionId, chat.sessions]
  );

  const loadChat = useCallback(async () => {
    const payload = await fetchJson<{ codexChat: CodexSidecarChatFile }>(
      `/api/canvas-projects/${encodeURIComponent(effectiveProjectId)}/codex-agent-chat`
    );
    setChat(normalizeState(payload.codexChat));
    setLoadedProjectId(effectiveProjectId);
    cursorRef.current = -1;
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
  }, [effectiveProjectId]);

  const saveChat = useCallback(
    async (nextChat: CodexSidecarState) => {
      if (loadedProjectId !== effectiveProjectId) return;
      await fetchJson<{ codexChat: CodexSidecarChatFile }>(
        `/api/canvas-projects/${encodeURIComponent(effectiveProjectId)}/codex-agent-chat`,
        {
          method: "PUT",
          body: JSON.stringify({
            codexChat: {
              version: 1,
              projectId: effectiveProjectId,
              updatedAt: new Date().toISOString(),
              activeSessionId: nextChat.activeSessionId,
              sessions: nextChat.sessions,
              messages: nextChat.messages,
            },
          }),
        }
      );
    },
    [effectiveProjectId, loadedProjectId]
  );

  const detect = useCallback(async () => {
    setIsDetecting(true);
    setStatus((current) => (current === "ready" || current === "running" ? current : "checking"));
    try {
      const payload = await fetchJson<{ info: CodexSidecarInfo }>("/api/codex-sidecar/detect");
      setInfo(payload.info);
      setError(payload.info.error && !payload.info.version ? payload.info.error : null);
      setStatus(payload.info.version ? "available" : payload.info.found && payload.info.error ? "error" : "missing");
      return payload.info;
    } catch (detectError) {
      const message = detectError instanceof Error ? detectError.message : "Failed to detect Codex CLI.";
      setError(message);
      setStatus("error");
      return { found: false, path: null, version: null, error: message };
    } finally {
      setIsDetecting(false);
    }
  }, []);

  const startSession = useCallback(async () => {
    if (!enabled || loadedProjectId !== effectiveProjectId || !activeSession) return;
    const startKey = `${effectiveProjectId}:${activeSession.id}:${activeSession.threadId ?? ""}`;
    if (startKeyRef.current === startKey) return;
    setStatus("starting");
    setError(null);
    const payload = await fetchJson<{ session: { threadId: string; status: CodexSidecarStatus } }>("/api/codex-sidecar/session", {
      method: "POST",
      body: JSON.stringify({
        projectId: effectiveProjectId,
        sessionId: activeSession.id,
        threadId: activeSession.threadId ?? null,
      }),
    });
    startKeyRef.current = `${effectiveProjectId}:${activeSession.id}:${payload.session.threadId}`;
    setStatus(payload.session.status === "running" ? "running" : "ready");
    setChat((current) =>
      current.activeSessionId === activeSession.id
        ? syncActiveSession(current, current.messages, { threadId: payload.session.threadId })
        : current
    );
  }, [activeSession, effectiveProjectId, enabled, loadedProjectId]);

  const handleEvents = useCallback((events: CodexSidecarEventEnvelope[]) => {
    if (events.length === 0) return;
    setChat((current) => {
      let next = current;
      for (const envelope of events) {
        if (envelope.sessionId !== next.activeSessionId) continue;
        switch (envelope.event.kind) {
          case "generationStarted":
            next = syncActiveSession(next, appendAssistantImageGenerationStarted(next.messages));
            break;
          case "sessionInit":
            next = syncActiveSession(next, next.messages, { threadId: envelope.event.threadId });
            break;
          case "textDelta":
            next = syncActiveSession(next, appendAssistantText(next.messages, envelope.event.text));
            break;
          default:
            break;
        }
      }
      return next;
    });

    for (const envelope of events) {
      if (envelope.sessionId !== chatRef.current.activeSessionId) continue;
      switch (envelope.event.kind) {
        case "imageGenerated": {
          if (handledImageEventIdsRef.current.has(envelope.id)) break;
          if (hasCodexImageAttachment(chatRef.current.messages, envelope.id)) break;
          handledImageEventIdsRef.current.add(envelope.id);
          const handler = onImageGeneratedRef.current;
          if (!handler) {
            setChat((current) =>
              syncActiveSession(current, appendAssistantText(current.messages, "\n\nCodex generated an image, but the canvas is not ready to place it."))
            );
            break;
          }
          void Promise.resolve(handler(envelope.event)).then(
            (placement) => {
              setChat((current) => syncActiveSession(current, appendAssistantGeneratedImage(current.messages, envelope.id, placement)));
            },
            (imageError) => {
              const message = imageError instanceof Error ? imageError.message : "Codex image placement failed.";
              setChat((current) => syncActiveSession(current, appendAssistantText(current.messages, `\n\nCodex 图片已生成，但放到画布失败：${message}`)));
            }
          );
          break;
        }
        case "turnComplete":
          setIsSending(false);
          setStatus(envelope.event.status === "completed" ? "ready" : "error");
          setError(envelope.event.error ?? null);
          break;
        case "error":
          setIsSending(false);
          setStatus("error");
          setError(envelope.event.message);
          break;
        case "sessionComplete":
          setIsSending(false);
          setStatus(envelope.event.ok ? "stopped" : "error");
          setError(envelope.event.ok ? null : envelope.event.message);
          break;
        case "status":
          setStatus(envelope.event.state === "running" ? "running" : "ready");
          break;
        default:
          break;
      }
    }
  }, []);

  const pollEvents = useCallback(async () => {
    const payload = await fetchJson<{ events: CodexSidecarEventEnvelope[]; cursor: number }>(
      `/api/codex-sidecar/events?projectId=${encodeURIComponent(effectiveProjectId)}&cursor=${cursorRef.current}`
    );
    cursorRef.current = payload.cursor;
    handleEvents(payload.events);
  }, [effectiveProjectId, handleEvents]);

  const primeEventCursor = useCallback(async () => {
    if (cursorRef.current >= 0) return;
    const payload = await fetchJson<{ cursor: number }>(
      `/api/codex-sidecar/events?projectId=${encodeURIComponent(effectiveProjectId)}&cursor=-1`
    );
    cursorRef.current = payload.cursor;
  }, [effectiveProjectId]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadChat().catch((loadError) => {
        setError(loadError instanceof Error ? loadError.message : "Failed to load Codex chat.");
        setLoadedProjectId(effectiveProjectId);
        setChat(createEmptyState());
      });
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [effectiveProjectId, loadChat]);

  useEffect(() => {
    if (loadedProjectId !== effectiveProjectId) return;
    const timeoutId = window.setTimeout(() => {
      void saveChat(chat).catch((saveError) => {
        console.warn("[codex-sidecar-agent] failed to save chat", saveError);
      });
    }, SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [chat, effectiveProjectId, loadedProjectId, saveChat]);

  useEffect(() => {
    if (!enabled || loadedProjectId !== effectiveProjectId || !activeSession) return;
    const autoDetectKey = `${effectiveProjectId}:${activeSession.id}`;
    if (autoDetectKeyRef.current === autoDetectKey) return;
    autoDetectKeyRef.current = autoDetectKey;
    const timeoutId = window.setTimeout(() => {
      void detect().then((detected) => {
        if (detected.version) {
          void startSession().catch((startError) => {
            setStatus("error");
            setError(startError instanceof Error ? startError.message : "Failed to start Codex session.");
          });
        }
      });
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [activeSession, detect, effectiveProjectId, enabled, loadedProjectId, startSession]);

  useEffect(() => {
    if (!enabled || loadedProjectId !== effectiveProjectId) return;
    const intervalId = window.setInterval(() => {
      void pollEvents().catch((pollError) => {
        console.warn("[codex-sidecar-agent] failed to poll events", pollError);
      });
    }, POLL_INTERVAL_MS);
    void pollEvents().catch(() => {});
    return () => window.clearInterval(intervalId);
  }, [effectiveProjectId, enabled, loadedProjectId, pollEvents]);

  const createChatSession = useCallback(() => {
    setChat((current) => {
      if (isSending || current.messages.length === 0) return current;
      const nextSession = createEmptyCodexSession();
      const synced = syncActiveSession(current, current.messages);
      cursorRef.current = -1;
      startKeyRef.current = "";
      return {
        activeSessionId: nextSession.id,
        messages: [],
        sessions: [nextSession, ...synced.sessions],
      };
    });
  }, [isSending]);

  const switchChatSession = useCallback(
    (sessionId: string) => {
      if (isSending) return;
      setChat((current) => {
        const target = current.sessions.find((session) => session.id === sessionId);
        if (!target || target.id === current.activeSessionId) return current;
        const synced = syncActiveSession(current, current.messages);
        cursorRef.current = -1;
        startKeyRef.current = "";
        return {
          ...synced,
          activeSessionId: target.id,
          messages: target.messages,
        };
      });
    },
    [isSending]
  );

  const deleteChatSession = useCallback(
    (sessionId: string) => {
      if (isSending) return;
      setChat((current) => {
        const synced = syncActiveSession(current, current.messages);
        const remaining = synced.sessions.filter((session) => session.id !== sessionId);
        const fallback = remaining[0] ?? createEmptyCodexSession();
        const nextActive = sessionId === current.activeSessionId ? fallback : remaining.find((session) => session.id === current.activeSessionId) ?? fallback;
        return {
          activeSessionId: nextActive.id,
          sessions: remaining.length > 0 ? remaining : [nextActive],
          messages: nextActive.messages,
        };
      });
    },
    [isSending]
  );

  const sendMessage = useCallback(
    async (displayMessage: string, options?: SendOptions) => {
      const now = new Date().toISOString();
      const requestText = options?.requestMessage?.trim() || displayMessage.trim();
      if (!requestText || !activeSession) return;
      setIsSending(true);
      setError(null);
      const userMessage: AgentMessage = {
        id: createMessageId("codex_user_message"),
        role: "user",
        content: displayMessage,
        createdAt: now,
        ...(options?.attachments?.length ? { attachments: options.attachments } : {}),
      };
      const assistantMessage: AgentMessage = {
        id: createMessageId("codex_assistant_message"),
        role: "assistant",
        content: "",
        createdAt: new Date().toISOString(),
      };
      setChat((current) => syncActiveSession(current, [...current.messages, userMessage, assistantMessage]));

      try {
        const referenceImages = await prepareCodexReferenceImages(options?.attachments);
        await startSession();
        await primeEventCursor();
        await fetchJson("/api/codex-sidecar/send", {
          method: "POST",
          body: JSON.stringify({
            projectId: effectiveProjectId,
            sessionId: activeSession.id,
            messageId: userMessage.id,
            text: requestText,
            referenceImages,
            ...(options?.attachments?.length ? { attachments: options.attachments } : {}),
          }),
        });
        setStatus("running");
      } catch (sendError) {
        const message = sendError instanceof Error ? sendError.message : "Failed to send Codex message.";
        setIsSending(false);
        setStatus("error");
        setError(message);
        setChat((current) => syncActiveSession(current, appendAssistantText(current.messages, message)));
      }
    },
    [activeSession, effectiveProjectId, primeEventCursor, startSession]
  );

  const refreshChatSessions = useCallback(async () => {
    await loadChat();
  }, [loadChat]);

  const interrupt = useCallback(async () => {
    setIsSending(false);
    await fetchJson("/api/codex-sidecar/interrupt", {
      method: "POST",
      body: JSON.stringify({ projectId: effectiveProjectId }),
    }).catch(() => undefined);
  }, [effectiveProjectId]);

  const stopSession = useCallback(async () => {
    setIsSending(false);
    startKeyRef.current = "";
    autoDetectKeyRef.current = "";
    await fetchJson("/api/codex-sidecar/session", {
      method: "DELETE",
      body: JSON.stringify({ projectId: effectiveProjectId }),
    }).catch(() => undefined);
    setStatus("stopped");
  }, [effectiveProjectId]);

  const reconnect = useCallback(async () => {
    await stopSession();
    const detected = await detect();
    if (!detected.version) return detected;
    await startSession().catch((startError) => {
      setStatus("error");
      setError(startError instanceof Error ? startError.message : "Failed to start Codex session.");
    });
    return detected;
  }, [detect, startSession, stopSession]);

  return {
    messages: chat.messages,
    chatSessions: chat.sessions,
    activeChatSessionId: chat.activeSessionId,
    activeThreadId: activeSession?.threadId ?? null,
    isSending,
    error,
    info,
    status,
    isDetecting,
    detect,
    reconnect,
    stopSession,
    createChatSession,
    switchChatSession,
    deleteChatSession,
    refreshChatSessions,
    sendMessage,
    interrupt,
  };
}
