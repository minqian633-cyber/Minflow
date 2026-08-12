export async function runAgentToolCallsSequentially<T, TResult>(
  toolCalls: readonly T[],
  execute: (toolCall: T, index: number) => Promise<TResult>
) {
  const results: TResult[] = [];
  for (const [index, toolCall] of toolCalls.entries()) {
    results.push(await execute(toolCall, index));
  }
  return results;
}

export function resolveAgentToolBatchTerminalStatus(input: {
  succeededCount: number;
  failedCount: number;
  cancelledCount: number;
}): "completed" | "failed" | "partially_failed" {
  const unsuccessfulCount = input.failedCount + input.cancelledCount;
  if (unsuccessfulCount === 0) return "completed";
  return input.succeededCount > 0 ? "partially_failed" : "failed";
}
