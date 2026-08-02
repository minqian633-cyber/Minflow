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
