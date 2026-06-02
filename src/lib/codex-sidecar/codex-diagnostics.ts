export type CodexDiagnosticFields = Record<string, unknown>;

const CODEX_DIAGNOSTIC_PREFIX = "[codex-agent]";
const MAX_DIAGNOSTIC_STRING_LENGTH = 180;

function nowMs() {
  return Date.now();
}

function redactDiagnosticString(value: string) {
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]");
}

function sanitizeDiagnosticValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    const clean = redactDiagnosticString(value);
    return clean.length > MAX_DIAGNOSTIC_STRING_LENGTH ? `${clean.slice(0, MAX_DIAGNOSTIC_STRING_LENGTH)}...` : clean;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return { count: value.length };
  if (typeof value === "object") return "[object]";
  return String(value);
}

function sanitizeDiagnosticFields(fields: CodexDiagnosticFields) {
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, sanitizeDiagnosticValue(value)])
  );
}

export function createCodexDiagnosticTraceId(prefix = "codex") {
  return `${prefix}_${nowMs()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function codexDiagnosticNow() {
  return nowMs();
}

export function logCodexDiagnostic(traceId: string | undefined | null, phase: string, fields: CodexDiagnosticFields = {}) {
  if (!traceId) return;
  console.info(CODEX_DIAGNOSTIC_PREFIX, {
    traceId,
    phase,
    at: new Date().toISOString(),
    ...sanitizeDiagnosticFields(fields),
  });
}

export function logCodexDiagnosticDuration(
  traceId: string | undefined | null,
  phase: string,
  startedAt: number,
  fields: CodexDiagnosticFields = {}
) {
  logCodexDiagnostic(traceId, phase, {
    ...fields,
    elapsedMs: Math.max(0, nowMs() - startedAt),
  });
}
