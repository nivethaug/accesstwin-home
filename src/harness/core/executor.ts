import { check } from "./gate-runner";
import { backoff, recovery, reject } from "./recovery";
import type { Store } from "./state";
import type { Workflow, Budget, Problem } from "./types";

// Tools return patches. Only a candidate that clears every gate is committed.
export async function execute<D, S extends string, G extends string, A>(
  flow: Workflow<D, S, G, A>,
  store: Store<D, S>,
  budget: Budget,
  signal: AbortSignal,
  answer: A | undefined,
  index: number,
  deadline: () => void,
): Promise<Problem | undefined> {
  const step = flow.steps[index];
  for (let attempt = 1; ; attempt++) {
    deadline();
    if (store.current.attempts >= budget.maxAttempts)
      return reject("Attempt budget exhausted.");
    store.emit("stage", {
      index,
      stage: step.tool,
      attempts: store.current.attempts + 1,
      message: "",
    });
    deadline();
    const context = { answer, signal, attempt };
    let issue: Problem | undefined;
    try {
      const patch = await flow.tools[step.tool](store.current.data, context);
      deadline();
      const candidate = { ...store.current.data, ...patch } as D;
      issue = await check(
        flow.gates,
        step.gates ?? [],
        candidate,
        context,
        (gate) => store.emit("gate", {}, gate),
      );
      deadline();
      if (!issue) {
        store.emit("commit", { data: candidate });
        return;
      }
    } catch (error) {
      deadline();
      issue = recovery(error);
    }
    if (issue.action !== "retry") return issue;
    if (store.current.retries >= budget.maxRetries)
      return reject("Retry limit reached. " + issue.message);
    store.emit("retry", {
      retries: store.current.retries + 1,
      message: issue.message,
    });
    await backoff(attempt, signal, issue.retryAfterMs);
  }
}
