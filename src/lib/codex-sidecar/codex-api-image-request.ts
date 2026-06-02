export const MINFLOW_API_IMAGE_REQUEST_MARKER = "MINFLOW_API_IMAGE_REQUEST";

export type CodexApiImageRequest = {
  prompt: string;
  referenceImageIndexes?: number[];
  count?: number;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function readCount(value: unknown) {
  const count = typeof value === "number" ? value : typeof value === "string" ? Number.parseInt(value, 10) : Number.NaN;
  return Number.isFinite(count) ? Math.min(8, Math.max(1, Math.floor(count))) : undefined;
}

function readReferenceIndexes(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const indexes = Array.from(
    new Set(
      value
        .map((item) => (typeof item === "number" ? item : typeof item === "string" ? Number.parseInt(item, 10) : Number.NaN))
        .filter((item) => Number.isFinite(item) && item >= 1 && item <= 6)
        .map((item) => Math.floor(item))
    )
  );
  return indexes.length > 0 ? indexes : undefined;
}

function parseRequest(value: unknown): CodexApiImageRequest | null {
  const record = asRecord(value);
  if (!record) return null;

  const prompt =
    readString(record.prompt) ||
    readString(record.finalPrompt) ||
    readString(record.final_image_prompt) ||
    readString(record.imagePrompt) ||
    readString(record.image_prompt);
  if (!prompt) return null;

  const referenceImageIndexes =
    readReferenceIndexes(record.referenceImages) ||
    readReferenceIndexes(record.reference_image_indexes) ||
    readReferenceIndexes(record.referenceImageIndexes) ||
    readReferenceIndexes(record.imageIndexes);

  return {
    prompt,
    ...(referenceImageIndexes ? { referenceImageIndexes } : {}),
    ...(readCount(record.count) ? { count: readCount(record.count) } : {}),
  };
}

function findJsonObjectEnd(text: string, startIndex: number) {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = startIndex; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = inString;
      continue;
    }
    if (char === "\"") {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }

  return -1;
}

export function extractCodexApiImageRequests(text: string) {
  const requests: CodexApiImageRequest[] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  const markerPattern = new RegExp(`${MINFLOW_API_IMAGE_REQUEST_MARKER}\\s*:`, "gi");
  let match: RegExpExecArray | null;

  while ((match = markerPattern.exec(text)) !== null) {
    let jsonStart = match.index + match[0].length;
    while (jsonStart < text.length && /\s/.test(text[jsonStart] ?? "")) jsonStart += 1;
    if (text[jsonStart] !== "{") continue;

    const jsonEnd = findJsonObjectEnd(text, jsonStart);
    if (jsonEnd < 0) continue;

    try {
      const request = parseRequest(JSON.parse(text.slice(jsonStart, jsonEnd)));
      if (request) {
        requests.push(request);
        ranges.push({ start: match.index, end: jsonEnd });
      }
    } catch {
      // Keep malformed text visible so the user can see what Codex returned.
    }

    markerPattern.lastIndex = Math.max(markerPattern.lastIndex, jsonEnd);
  }

  if (ranges.length === 0) return { requests, cleanedText: text };

  let cursor = 0;
  const parts: string[] = [];
  for (const range of ranges) {
    parts.push(text.slice(cursor, range.start));
    cursor = range.end;
  }
  parts.push(text.slice(cursor));

  return {
    requests,
    cleanedText: parts.join("").replace(/\n{3,}/g, "\n\n").trim(),
  };
}
