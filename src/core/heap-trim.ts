let lastTrimMs = 0;

export function maybeTrimHeap(thresholdMb = 20, minIntervalMs = 45_000): boolean {
  const gcFn = (globalThis as { gc?: () => void }).gc;
  if (typeof gcFn !== 'function') return false;
  const now = Date.now();
  if (now - lastTrimMs < minIntervalMs) return false;
  if (process.memoryUsage().heapTotal < thresholdMb * 1024 * 1024) return false;
  lastTrimMs = now;
  try {
    gcFn();
    return true;
  } catch {
    return false;
  }
}
