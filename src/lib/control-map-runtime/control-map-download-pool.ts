export type ControlMapDownloadPoolResult =
  | { hasError: false }
  | { hasError: true; error: unknown };

export async function runControlMapDownloadPool<T>(
  items: readonly T[],
  maxConcurrency: number,
  shouldStop: () => boolean,
  download: (item: T, index: number) => Promise<void>
): Promise<ControlMapDownloadPoolResult> {
  let nextIndex = 0;
  let failure: ControlMapDownloadPoolResult = { hasError: false };
  const runWorker = async () => {
    while (!shouldStop()) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      try {
        await download(items[index], index);
      } catch (error) {
        if (!failure.hasError) failure = { hasError: true, error };
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(Math.max(1, maxConcurrency), items.length) },
      () => runWorker()
    )
  );
  return failure;
}
