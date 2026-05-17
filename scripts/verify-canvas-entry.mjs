import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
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

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

const startScript = read("start-minflow.bat");
const legacyWorkflowPage = read("src/app/(app)/studio/workflow/page.tsx");
const projectsPage = read("src/app/canvas/projects/page.tsx");
const projectPage = read("src/app/canvas/project/[projectId]/page.tsx");

assertIncludes(startScript, "http://127.0.0.1:3020/canvas/projects", "desktop start entry");
assertNotIncludes(startScript, "http://127.0.0.1:3020/studio/workflow", "desktop start entry");

assertIncludes(legacyWorkflowPage, "redirect", "legacy workflow route redirect");
assertIncludes(legacyWorkflowPage, 'redirect("/canvas/projects")', "legacy workflow route target");
assertNotIncludes(legacyWorkflowPage, "<WorkflowCanvas", "legacy workflow route direct canvas render");

assertIncludes(projectsPage, "ProjectHome", "project list route");
assertIncludes(projectPage, "<WorkflowCanvas projectId={decodeURIComponent(projectId)} />", "project detail route");

console.log("Canvas entry verification passed.");
