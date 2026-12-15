const FILES_PER_REQUEST = 500;

export function buildUploadBatches(files: File[], maxFiles: number, maxBatchBytes?: number): File[][] {
  const limit = Math.min(maxFiles, FILES_PER_REQUEST);
  const result: File[][] = [];
  let current: File[] = [];
  let currentBytes = 0;

  for (const file of files) {
    const exceedsCount = current.length >= limit;
    const exceedsSize =
      maxBatchBytes !== undefined && current.length > 0 && currentBytes + file.size >= maxBatchBytes;

    if (exceedsCount || exceedsSize) {
      result.push(current);
      current = [];
      currentBytes = 0;
    }

    current.push(file);
    currentBytes += file.size;
  }

  if (current.length > 0) result.push(current);
  return result;
}
