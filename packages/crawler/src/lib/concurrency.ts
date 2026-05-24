export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  shouldStop?: () => boolean,
) {
  const safeConcurrency = Math.max(1, Math.floor(concurrency));
  let currentIndex = 0;

  const workers = Array.from(
    { length: Math.min(safeConcurrency, Math.max(items.length, 1)) },
    async () => {
      while (true) {
        if (shouldStop?.()) {
          return;
        }

        const nextIndex = currentIndex;
        currentIndex += 1;
        if (nextIndex >= items.length) {
          return;
        }

        await worker(items[nextIndex], nextIndex);
      }
    },
  );

  await Promise.all(workers);
}
