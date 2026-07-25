import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { WorkflowControlMapProcessor } from "@/components/workflow/workflow-types";
import { CONTROL_MAP_MAX_SOURCE_BYTES } from "@/components/workflow/control-map/control-map-process-contract";
import {
  probeLocalControlMapRuntime,
  resolveLocalControlMapRuntimeRoot,
} from "./local-control-map-runtime";

const WORKER_RELATIVE_PATH = path.join(
  "services",
  "control-map",
  "runtime",
  "control_map_worker.py"
);
const PROCESS_TIMEOUT_MS = 2 * 60 * 1000;
const MAX_OUTPUT_BYTES = 128 * 1024 * 1024;

type WorkerMetadata = {
  processor: WorkflowControlMapProcessor;
  width: number;
  height: number;
  mimeType: "image/png";
  runtimeName: string;
};

export type LocalControlMapProcessInput = {
  processor: WorkflowControlMapProcessor;
  sourceBytes: Uint8Array;
};

export type LocalControlMapProcessResult = WorkerMetadata & {
  bytes: Uint8Array;
  fileName: string;
};

let processingQueue: Promise<void> = Promise.resolve();

function withProcessingLock<T>(task: () => Promise<T>) {
  const result = processingQueue.then(task, task);
  processingQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

function parseWorkerMetadata(value: string, processor: WorkflowControlMapProcessor): WorkerMetadata {
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const raw: unknown = JSON.parse(lines.at(-1) ?? "null");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Control Map worker returned invalid metadata.");
  }
  const record = raw as Record<string, unknown>;
  if (
    record.processor !== processor ||
    typeof record.width !== "number" ||
    !Number.isInteger(record.width) ||
    record.width <= 0 ||
    typeof record.height !== "number" ||
    !Number.isInteger(record.height) ||
    record.height <= 0 ||
    record.mimeType !== "image/png" ||
    typeof record.runtimeName !== "string" ||
    !record.runtimeName.trim()
  ) {
    throw new Error("Control Map worker returned invalid metadata.");
  }
  return {
    processor,
    width: record.width,
    height: record.height,
    mimeType: "image/png",
    runtimeName: record.runtimeName.trim(),
  };
}

function runWorker(
  executable: string,
  worker: string,
  models: string,
  input: string,
  output: string,
  processor: string
) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(
      executable,
      [
        worker,
        "--processor",
        processor,
        "--input",
        input,
        "--output",
        output,
        "--models",
        models,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, PROCESS_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout = `${stdout}${chunk.toString("utf8")}`.slice(-64 * 1024);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString("utf8")}`.slice(-64 * 1024);
    });
    child.on("error", () => {
      clearTimeout(timeout);
      reject(new Error("Private Control Map worker could not be started."));
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      if (timedOut) {
        reject(new Error("Control Map processing timed out."));
        return;
      }
      if (code === 0) {
        resolve(stdout);
        return;
      }
      const diagnostic = stderr.trim().split(/\r?\n/).at(-1)?.trim();
      reject(
        new Error(
          diagnostic
            ? `Private Control Map worker failed. ${diagnostic}`
            : "Private Control Map worker failed."
        )
      );
    });
  });
}

async function processAtRoot(
  root: string,
  input: LocalControlMapProcessInput
): Promise<LocalControlMapProcessResult> {
  if (
    input.processor !== "canny" &&
    input.processor !== "lineart" &&
    input.processor !== "depth" &&
    input.processor !== "pose"
  ) {
    throw new Error(`The ${input.processor} processor is not available in this runtime phase.`);
  }
  if (input.sourceBytes.byteLength <= 0) throw new Error("Control Map source image is empty.");
  if (input.sourceBytes.byteLength > CONTROL_MAP_MAX_SOURCE_BYTES) {
    throw new Error("Control Map source image exceeds the 64 MB limit.");
  }
  const processingRoot = path.join(root, "processing");
  await mkdir(processingRoot, { recursive: true });
  const jobRoot = await mkdtemp(path.join(processingRoot, "job-"));
  const sourcePath = path.join(jobRoot, "source-image.bin");
  const outputPath = path.join(jobRoot, "control-map.png");
  try {
    await writeFile(sourcePath, input.sourceBytes);
    const stdout = await runWorker(
      path.join(root, "runtime", "python", "python.exe"),
      path.join(process.cwd(), WORKER_RELATIVE_PATH),
      path.join(root, "runtime", "models"),
      sourcePath,
      outputPath,
      input.processor
    );
    const metadata = parseWorkerMetadata(stdout, input.processor);
    const bytes = await readFile(outputPath);
    if (bytes.byteLength <= 0 || bytes.byteLength > MAX_OUTPUT_BYTES) {
      throw new Error("Control Map worker returned an invalid output file.");
    }
    return {
      ...metadata,
      bytes,
      fileName: `control-map-${input.processor}-${Date.now()}.png`,
    };
  } finally {
    await rm(jobRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function processLocalControlMapImage(
  input: LocalControlMapProcessInput,
  baseOverride?: string
) {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("Local Control Map processing currently requires Windows x64.");
  }
  const probe = await probeLocalControlMapRuntime(input.processor, baseOverride);
  if (probe.availability !== "ready") {
    throw new Error("Control Map runtime is not installed for this processor.");
  }
  const root = resolveLocalControlMapRuntimeRoot(baseOverride);
  return withProcessingLock(() => processAtRoot(root, input));
}
