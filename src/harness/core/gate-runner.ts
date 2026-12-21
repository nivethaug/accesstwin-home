import type { Gate, Context } from "./types";
export async function check<D, G extends string, A>(
  gates: Record<G, Gate<D, A>>,
  names: readonly G[],
  candidate: D,
  context: Context<A>,
  notify: (gate: G) => void,
) {
  for (const name of names) {
    context.signal.throwIfAborted();
    notify(name);
    context.signal.throwIfAborted();
    const issue = await gates[name](candidate, context);
    if (issue) return issue;
  }
}
