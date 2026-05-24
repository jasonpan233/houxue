export function sleep(milliseconds: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export function randomIntInclusive(minimum: number, maximum: number) {
  if (maximum <= minimum) {
    return minimum;
  }

  return Math.floor(Math.random() * (maximum - minimum + 1)) + minimum;
}

export function chunkArray<T>(items: readonly T[], chunkSize: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
}

export function formatError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export function toIsoTimestamp(date: Date) {
  return date.toISOString();
}
