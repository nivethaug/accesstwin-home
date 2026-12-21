import type { Budget, Problem } from "./types.ts";
export function limits(input: Partial<Budget> = {}): Budget {
  const budget = {
    maxAttempts: 40,
    maxRetries: 2,
    maxActiveMs: 30000,
    ...input,
  };
  for (const [key, value] of Object.entries(budget))
    if (
      !Number.isSafeInteger(value) ||
      value < (key === "maxRetries" ? 0 : 1) ||
      value > 2147483647
    )
      throw RangeError("Invalid " + key);
  return budget;
}
export class RetryableError extends Error {
  readonly retryAfterMs?: number;
  constructor(message: string, ms?: number) {
    super(message);
    this.retryAfterMs = ms;
  }
}
export function retryAfter(value: string | null, now = Date.now()) {
  if (!value) return undefined;
  const ms = /^\d+(\.\d+)?$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms)) : undefined;
}
export function backoff(attempt: number, signal: AbortSignal, hint = 0) {
  signal.throwIfAborted();
  const ms = Math.max(hint, Math.min(4000, 200 * 2 ** (attempt - 1)));
  if (!Number.isFinite(ms) || ms > 30000)
    throw Error("Retry wait exceeds policy");
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
export function recovery(error: unknown): Problem {
  return {
    retryAfterMs:
      error instanceof RetryableError ? error.retryAfterMs : undefined,
    action: error instanceof RetryableError ? "retry" : "fail",
    message: error instanceof Error ? error.message : String(error),
  };
}
export const pause = (message: string): Problem => ({
  action: "pause",
  message,
});
export const reject = (message: string): Problem => ({
  action: "fail",
  message,
});
