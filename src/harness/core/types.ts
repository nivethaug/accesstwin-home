export type Budget = {
  maxAttempts: number;
  maxRetries: number;
  maxActiveMs: number;
};
export type Context<A> = { signal: AbortSignal; answer?: A; attempt: number };
type Result<T> = T | Promise<T>;
export type Tool<D, A> = (
  data: Readonly<D>,
  context: Context<A>,
) => Result<Partial<D>>;
export type Problem = {
  action: "retry" | "pause" | "fail";
  message: string;
  retryAfterMs?: number;
};
export type Gate<D, A> = (
  candidate: Readonly<D>,
  context: Context<A>,
) => Result<Problem | undefined>;
export type Workflow<D, S extends string, G extends string, A = never> = {
  tools: Record<S, Tool<D, A>>;
  gates: Record<G, Gate<D, A>>;
  steps: readonly {
    tool: S;
    gates?: readonly G[];
    when?: (data: Readonly<D>) => boolean;
  }[];
  budget?: Partial<Budget>;
  completion?: (data: Readonly<D>) => string | undefined;
};
export type Status =
  "idle" | "running" | "paused" | "failed" | "cancelled" | "complete";
export type Snapshot<D, S> = Readonly<{
  data: Readonly<D>;
  stage: S;
  index: number;
  status: Status;
  attempts: number;
  retries: number;
  message: string;
}>;
export type Event<D, S> = {
  type:
    | "start"
    | "stage"
    | "gate"
    | "commit"
    | "retry"
    | "pause"
    | "resume"
    | "skip"
    | "cancel"
    | "fail"
    | "complete";
  gate?: string;
  state: Snapshot<D, S>;
};
