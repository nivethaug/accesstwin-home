import type { Workflow, Budget } from "./types";
import { execute } from "./executor";
import { createState } from "./state";
import { limits, recovery } from "./recovery";

// One run per input revision. Human wait time is excluded from the active budget.
export function createRun<D, S extends string, G extends string, A>(
  flow: Workflow<D, S, G, A>,
  initial: D,
  options: Partial<Budget> = {},
) {
  if (!flow.steps.length) throw Error("Workflow needs a step.");
  const store = createState<D, S>(initial, flow.steps[0].tool);
  const budget = limits({ ...flow.budget, ...options });
  const controller = new AbortController(),
    signal = controller.signal;
  let remaining = budget.maxActiveMs;
  function cancel() {
    if (["complete", "failed", "cancelled"].includes(store.current.status))
      return;
    controller.abort();
    store.emit("cancel", { status: "cancelled", message: "Cancelled" });
  }
  async function advance(resume: boolean, answer?: A) {
    if (store.current.status !== (resume ? "paused" : "idle"))
      throw Error("Invalid workflow transition.");
    const started = performance.now();
    const timeout = () =>
      controller.abort(Error("Active time budget exhausted."));
    const timer = setTimeout(timeout, remaining);
    let stop: () => void;
    const interrupted = new Promise<never>((_, fail) => {
      stop = () => fail(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
    });
    void interrupted.catch(() => {});
    const deadline = () => {
      if (performance.now() - started >= remaining) timeout();
      signal.throwIfAborted();
    };
    try {
      store.emit(resume ? "resume" : "start", {
        status: "running",
        message: "",
      });
      for (let i = store.current.index; i < flow.steps.length; i++) {
        deadline();
        const step = flow.steps[i];
        if (step.when && !step.when(store.current.data)) {
          store.emit("skip", { stage: step.tool, index: i });
          continue;
        }
        const issue = await Promise.race([
          execute(flow, store, budget, signal, answer, i, deadline),
          interrupted,
        ]);
        deadline();
        answer = undefined;
        if (issue) {
          const paused = issue.action === "pause";
          store.emit(paused ? "pause" : "fail", {
            status: paused ? "paused" : "failed",
            message: issue.message,
          });
          return store.current;
        }
      }
      deadline();
      const missing = flow.completion?.(store.current.data);
      deadline();
      if (missing) throw Error(missing);
      store.emit("complete", { status: "complete" });
    } catch (error) {
      if (!signal.aborted || signal.reason?.name !== "AbortError")
        store.emit("fail", {
          status: "failed",
          message: recovery(error).message,
        });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop!);
      remaining -= performance.now() - started;
    }
    return store.current;
  }
  return {
    get state() {
      return store.current;
    },
    subscribe: store.subscribe,
    start: () => advance(false),
    resume: (answer: A) => advance(true, answer),
    cancel,
  };
}
