import { NextResponse } from "next/server";
import { isWorkflowControlMapProcessor } from "@/components/workflow/control-map/control-map-contract";
import { CONTROL_MAP_MAX_SOURCE_BYTES } from "@/components/workflow/control-map/control-map-process-contract";
import { processLocalControlMapImage } from "@/lib/control-map-runtime/local-control-map-processor";
import { controlMapRuntimeErrorMessage } from "@/lib/control-map-runtime/local-control-map-runtime";
import { canMutateLocalControlMapRuntime } from "@/lib/control-map-runtime/web-runtime-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store, max-age=0",
};

export async function POST(request: Request) {
  if (!canMutateLocalControlMapRuntime(request)) {
    return NextResponse.json(
      { error: "Hosted Web Control Map processing worker is not configured on this server." },
      { status: 409, headers: noStoreHeaders }
    );
  }
  const processor = request.headers.get("x-control-map-processor");
  if (!isWorkflowControlMapProcessor(processor)) {
    return NextResponse.json(
      { error: "Unsupported Control Map processor." },
      { status: 400, headers: noStoreHeaders }
    );
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > CONTROL_MAP_MAX_SOURCE_BYTES) {
    return NextResponse.json(
      { error: "Control Map source image exceeds the 64 MB limit." },
      { status: 413, headers: noStoreHeaders }
    );
  }

  try {
    const source = new Uint8Array(await request.arrayBuffer());
    if (source.byteLength <= 0 || source.byteLength > CONTROL_MAP_MAX_SOURCE_BYTES) {
      return NextResponse.json(
        { error: source.byteLength <= 0 ? "Control Map source image is empty." : "Control Map source image exceeds the 64 MB limit." },
        { status: source.byteLength <= 0 ? 400 : 413, headers: noStoreHeaders }
      );
    }
    const result = await processLocalControlMapImage({ processor, sourceBytes: source });
    const responseBuffer = new ArrayBuffer(result.bytes.byteLength);
    new Uint8Array(responseBuffer).set(result.bytes);
    return new Response(responseBuffer, {
      status: 200,
      headers: {
        ...noStoreHeaders,
        "Content-Type": result.mimeType,
        "Content-Length": String(result.bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        "X-Control-Map-Processor": result.processor,
        "X-Control-Map-Width": String(result.width),
        "X-Control-Map-Height": String(result.height),
        "X-Control-Map-File-Name": encodeURIComponent(result.fileName),
        "X-Control-Map-Runtime-Name": encodeURIComponent(result.runtimeName),
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: controlMapRuntimeErrorMessage(error) },
      { status: 500, headers: noStoreHeaders }
    );
  }
}
