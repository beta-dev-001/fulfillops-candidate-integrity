export function retryDelayMs(attempt: number, baseMs = 1000, maxMs = 60000): number {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
}
export function nextAttemptAt(attempt: number, now: Date): string {
  return new Date(now.getTime() + retryDelayMs(attempt)).toISOString();
}
