export type ControlMapWebRuntimeMode = "local" | "hosted";

type ControlMapRuntimeEnvironment = {
  NODE_ENV?: string;
  MINFLOW_LOCAL_CONTROL_MAP_RUNTIME?: string;
};

function normalizeHostname(value: string) {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const closingBracket = trimmed.indexOf("]");
    return closingBracket >= 0 ? trimmed.slice(1, closingBracket) : trimmed;
  }
  return trimmed.split(":", 1)[0] ?? "";
}

export function isLoopbackControlMapHostname(value: string) {
  const hostname = normalizeHostname(value);
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function resolveControlMapWebRuntimeMode(
  request: Request,
  environment: ControlMapRuntimeEnvironment = process.env
): ControlMapWebRuntimeMode {
  let requestHostname = "";
  try {
    requestHostname = new URL(request.url).hostname;
  } catch {
    return "hosted";
  }

  const hostHeader = request.headers.get("host") ?? "";
  const localOrigin =
    isLoopbackControlMapHostname(requestHostname) && isLoopbackControlMapHostname(hostHeader);
  const locallyEnabled =
    environment.NODE_ENV === "development" ||
    environment.MINFLOW_LOCAL_CONTROL_MAP_RUNTIME === "1";
  return localOrigin && locallyEnabled ? "local" : "hosted";
}

export function canMutateLocalControlMapRuntime(
  request: Request,
  environment: ControlMapRuntimeEnvironment = process.env
) {
  if (resolveControlMapWebRuntimeMode(request, environment) !== "local") return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return isLoopbackControlMapHostname(new URL(origin).hostname);
  } catch {
    return false;
  }
}
