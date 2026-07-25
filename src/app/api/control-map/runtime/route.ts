import { NextResponse } from "next/server";
import { isWorkflowControlMapProcessor } from "@/components/workflow/control-map/control-map-contract";
import {
  parseControlMapRuntimeInstallRequest,
  type ControlMapRuntimeInstallProgress,
  type ControlMapRuntimeProbeResult,
} from "@/components/workflow/control-map/control-map-runtime-contract";
import {
  cancelLocalControlMapRuntime,
  controlMapRuntimeErrorMessage,
  installLocalControlMapRuntime,
  probeLocalControlMapRuntime,
} from "@/lib/control-map-runtime/local-control-map-runtime";
import {
  canMutateLocalControlMapRuntime,
  resolveControlMapWebRuntimeMode,
} from "@/lib/control-map-runtime/web-runtime-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};

function hostedProbe(processor: ControlMapRuntimeProbeResult["processor"]): ControlMapRuntimeProbeResult {
  return {
    runtimeId: "control-map-hosted-worker-v1",
    processor,
    availability: "unsupported",
    requiredDownloadBytes: 0,
    requiredDiskBytes: 0,
    downloadedBytes: 0,
    missingArtifacts: [],
    installedArtifactIds: [],
    canResume: false,
    errorMessage: "Hosted Web Control Map worker is not configured on this server.",
  };
}

async function readInstallRequest(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("control-map-runtime-invalid-request-body");
  }
  const record = Object.fromEntries(Object.entries(body));
  if (Object.keys(record).some((key) => key !== "input")) {
    throw new Error("control-map-runtime-invalid-request-body");
  }
  return parseControlMapRuntimeInstallRequest(record.input);
}

export async function GET(request: Request) {
  const processor = new URL(request.url).searchParams.get("processor");
  if (!isWorkflowControlMapProcessor(processor)) {
    return NextResponse.json(
      { error: "Unsupported Control Map processor." },
      { status: 400, headers: noStoreHeaders }
    );
  }
  if (resolveControlMapWebRuntimeMode(request) === "hosted") {
    return NextResponse.json(hostedProbe(processor), { headers: noStoreHeaders });
  }
  try {
    return NextResponse.json(await probeLocalControlMapRuntime(processor), {
      headers: noStoreHeaders,
    });
  } catch (error) {
    return NextResponse.json(
      { error: controlMapRuntimeErrorMessage(error) },
      { status: 500, headers: noStoreHeaders }
    );
  }
}

export async function POST(request: Request) {
  if (!canMutateLocalControlMapRuntime(request)) {
    return NextResponse.json(
      { error: "Hosted Web uses a server-managed Control Map worker and cannot install local tools." },
      { status: 409, headers: noStoreHeaders }
    );
  }
  let input;
  try {
    input = await readInstallRequest(request);
  } catch (error) {
    return NextResponse.json(
      { error: controlMapRuntimeErrorMessage(error) },
      { status: 400, headers: noStoreHeaders }
    );
  }

  const encoder = new TextEncoder();
  let streamOpen = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (frame: unknown) => {
        if (!streamOpen) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
        } catch {
          streamOpen = false;
        }
      };
      const onProgress = (progress: ControlMapRuntimeInstallProgress) => {
        write({ type: "progress", progress });
      };
      void installLocalControlMapRuntime(input, onProgress)
        .then((result) => write({ type: "result", result }))
        .catch((error) => write({ type: "error", error: controlMapRuntimeErrorMessage(error) }))
        .finally(() => {
          if (!streamOpen) return;
          streamOpen = false;
          controller.close();
        });
    },
    cancel() {
      streamOpen = false;
      cancelLocalControlMapRuntime(input);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...noStoreHeaders,
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(request: Request) {
  if (!canMutateLocalControlMapRuntime(request)) {
    return NextResponse.json(
      { error: "Hosted Web does not expose local Control Map runtime cancellation." },
      { status: 409, headers: noStoreHeaders }
    );
  }
  try {
    cancelLocalControlMapRuntime(await readInstallRequest(request));
    return NextResponse.json({ ok: true }, { headers: noStoreHeaders });
  } catch (error) {
    return NextResponse.json(
      { error: controlMapRuntimeErrorMessage(error) },
      { status: 400, headers: noStoreHeaders }
    );
  }
}
