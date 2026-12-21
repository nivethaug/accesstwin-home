import { it, expect, vi } from "vitest";
import { createRun } from "./orchestrator";
import type { Workflow } from "./types";
import { pause, RetryableError } from "./recovery";

type TestFlow = Workflow<
  { n: number },
  "increment" | "finish",
  "check",
  number
>;
function flow(): TestFlow {
  return {
    steps: [{ tool: "increment", gates: ["check"] }, { tool: "finish" }],
    tools: {
      increment: ({ n }) => ({ n: n + 1 }),
      finish: ({ n }) => ({ n: n * 2 }),
    },
    gates: { check: () => undefined },
  };
}
it("retries a rejected candidate without committing its patch", async () => {
  const f = flow();
  f.gates.check = ({ n }, { attempt }) => {
    expect(n).toBe(2);
    return attempt === 1 ? { action: "retry", message: "again" } : undefined;
  };
  const run = createRun(f, { n: 1 }),
    events: string[] = [];
  run.subscribe((e) => events.push(e.type));
  expect(await run.start()).toMatchObject({
    status: "complete",
    attempts: 3,
    retries: 1,
    data: { n: 4 },
  });
  expect(events).toEqual([
    "start",
    "stage",
    "gate",
    "retry",
    "stage",
    "gate",
    "commit",
    "stage",
    "commit",
    "complete",
  ]);
});
it("bounds retryable exceptions across the run", async () => {
  const f = flow();
  f.tools.increment = () => {
    throw new RetryableError("temporary");
  };
  expect(await createRun(f, { n: 0 }, { maxRetries: 1 }).start()).toMatchObject(
    {
      status: "failed",
      attempts: 2,
      retries: 1,
      data: { n: 0 },
      message: expect.stringContaining("Retry limit"),
    },
  );
});
it("permanent exceptions fail immediately", async () => {
  const f = flow();
  f.tools.increment = () => {
    throw Error("bad input");
  };
  expect(await createRun(f, { n: 0 }).start()).toMatchObject({
    status: "failed",
    attempts: 1,
    message: "bad input",
  });
});
it("pauses and resumes only at the interrupted stage, preserving attempt limits", async () => {
  const f = flow();
  f.gates.check = (_, ctx) => (ctx.answer === 5 ? undefined : pause("Review"));
  const run = createRun(f, { n: 4 }, { maxAttempts: 2 });
  expect((await run.start()).status).toBe("paused");
  expect(await run.resume(5)).toMatchObject({
    status: "failed",
    attempts: 2,
    message: "Attempt budget exhausted.",
    data: { n: 5 },
  });
  await expect(run.resume(5)).rejects.toThrow("transition");
});
it("aborts pending work and ignores late results", async () => {
  const f = flow();
  let resolve!: (patch: { n: number }) => void;
  let signal!: AbortSignal;
  f.tools.increment = (_, ctx) => {
    signal = ctx.signal;
    return new Promise((done) => (resolve = done));
  };
  const run = createRun(f, { n: 1 });
  const pending = run.start();
  await expect(run.start()).rejects.toThrow("transition");
  run.cancel();
  expect((await pending).status).toBe("cancelled");
  expect(signal.aborted).toBe(true);
  resolve({ n: 90 });
  await Promise.resolve();
  expect(run.state.data.n).toBe(1);
});
it("times out even a non-cooperative gate and rejects invalid budgets", async () => {
  vi.useFakeTimers();
  try {
    const f = flow();
    f.gates.check = () => new Promise(() => {});
    expect(() => createRun(f, { n: 0 }, { maxRetries: Infinity })).toThrow();
    const run = createRun(f, { n: 0 }, { maxActiveMs: 20 });
    const result = run.start();
    await vi.advanceTimersByTimeAsync(22);
    expect(await result).toMatchObject({
      status: "failed",
      message: "Active time budget exhausted.",
      data: { n: 0 },
    });
  } finally {
    vi.useRealTimers();
  }
});
it("can cancel from a stage event or during human review", async () => {
  const f = flow();
  const run = createRun(f, { n: 2 });
  run.subscribe((e) => {
    if (e.type === "stage") run.cancel();
  });
  expect((await run.start()).status).toBe("cancelled");
  f.gates.check = () => pause("wait");
  const other = createRun(f, { n: 2 });
  await other.start();
  other.cancel();
  await expect(other.resume(1)).rejects.toThrow();
});
