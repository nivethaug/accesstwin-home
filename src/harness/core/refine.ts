export type Evidence = { score: number; fingerprint: string; feedback: string };
export type Effort = "low" | "standard";
export type Review<T> = { value: T; evidence: Evidence };
export type Cycle<T, J> = {
  plan: (
    best: Review<T> | undefined,
    feedback: string,
    effort: Effort,
  ) => J | undefined;
  work: (job: J, signal: AbortSignal) => Promise<unknown>;
  verify: (raw: unknown, base: T | undefined) => Review<T>;
  final: (value: T) => Evidence;
};
export type Progress = {
  round: number;
  outcome: "accepted" | "rejected" | "repeated" | "interrupted";
  score?: number;
};
// Re-plan from the best verified state, never a growing transcript of failed attempts.
export async function refine<T, J>(
  cycle: Cycle<T, J>,
  signal: AbortSignal,
  corrections = 2,
  onProgress?: (p: Progress) => void,
) {
  if (!Number.isInteger(corrections) || corrections < 0 || corrections > 10)
    throw RangeError("Invalid correction limit");
  let best: Review<T> | undefined,
    first: Review<T> | undefined,
    feedback = "";
  const seen = new Set<string>();
  const history: Progress[] = [];
  function emit(p: Progress) {
    history.push(p);
    onProgress?.(p);
  }
  for (let round = 0; round <= corrections; round++) {
    signal.throwIfAborted();
    let raw: unknown;
    try {
      const job = cycle.plan(
        best && structuredClone(best),
        feedback.slice(0, 360),
        round === 0 ? "standard" : "low",
      );
      if (job === undefined) break;
      signal.throwIfAborted();
      raw = await cycle.work(job, signal);
    } catch (e) {
      signal.throwIfAborted();
      if (!best) throw e;
      emit({ round, outcome: "interrupted" });
      break;
    }
    signal.throwIfAborted();
    let next: Review<T>;
    try {
      next = cycle.verify(raw, best && structuredClone(best.value));
      if (!Number.isFinite(next.evidence.score) || !next.evidence.fingerprint)
        throw Error("Invalid evidence");
    } catch (e) {
      if (!best) throw e;
      feedback =
        "Last change failed validation. Recheck the output constraints. " +
        best.evidence.feedback;
      emit({ round, outcome: "rejected" });
      continue;
    }
    const { fingerprint, score } = next.evidence;
    if (seen.has(fingerprint)) {
      emit({ round, outcome: "repeated", score });
      break;
    }
    seen.add(fingerprint);
    if (!best || score > best.evidence.score + 1e-7) {
      best = structuredClone(next);
      first ??= structuredClone(next);
      feedback = next.evidence.feedback;
      emit({ round, outcome: "accepted", score });
    } else {
      feedback =
        "Previous change did not improve the independent check. " +
        best.evidence.feedback;
      emit({ round, outcome: "rejected", score });
    }
  }
  signal.throwIfAborted();
  if (!best || !first) throw Error("No verified output");
  const proof = cycle.final(structuredClone(best.value));
  if (
    proof.fingerprint !== best.evidence.fingerprint ||
    proof.score !== best.evidence.score
  )
    throw Error("Final verification mismatch");
  return { best: best.value, first: first.value, history };
}
