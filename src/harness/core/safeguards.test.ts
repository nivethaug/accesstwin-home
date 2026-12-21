import { expect, it, vi } from "vitest";
import { createRun } from "./orchestrator";
import { ledger } from "./usage";
import { mcpTool } from "./mcp";
import { refine } from "./refine";
import { RetryableError, retryAfter } from "./recovery";
import type { Workflow } from "./types";
it("keeps verified output if preparing the next job fails", async () => {
  const evidence = { score: 1, fingerprint: "one", feedback: "" };
  const result = await refine<number, number>(
    {
      plan(best) {
        if (best) throw Error("Unable to prepare correction");
        return 1;
      },
      work: async (n) => n,
      verify: () => ({ value: 1, evidence }),
      final: () => evidence,
    },
    new AbortController().signal,
  );
  expect(result.best).toBe(1);
  expect(result.history.at(-1)?.outcome).toBe("interrupted");
});
const flow: Workflow<{ value: number }, "job", never> = {
  tools: { job: () => ({ value: 1 }) },
  gates: {},
  steps: [{ tool: "job" }],
  completion: (d) => (d.value !== 1 ? "Missing output" : undefined),
};
it("requires completion evidence even after successful tools", async () => {
  const run = createRun({ ...flow, tools: { job: () => ({}) } }, { value: 0 });
  expect(await run.start()).toMatchObject({
    status: "failed",
    message: "Missing output",
  });
});
it("honors retry-after seconds and dates, aborts waits at the active deadline", async () => {
  expect(retryAfter("3")).toBe(3000);
  expect(retryAfter("Thu, 01 Jan 1970 00:00:10 GMT", 2500)).toBe(7500);
  vi.useFakeTimers();
  try {
    const job = vi.fn(() => {
      throw new RetryableError("busy", 1200);
    });
    const pending = createRun(
      { ...flow, tools: { job } },
      { value: 0 },
      { maxActiveMs: 400 },
    ).start();
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({
      status: "failed",
      message: "Active time budget exhausted.",
    });
    expect(job).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
it("reserves before dispatch, charges unknown calls conservatively, and prevents double settlement", () => {
  const meter = ledger(
    { calls: 3, tokens: 220, usd: 0.0005 },
    { inputPerMillion: 1, outputPerMillion: 5 },
  );
  const upper = { input: 100, output: 40 };
  const settle = meter.reserve(upper);
  expect(() => meter.reserve(upper)).toThrow();
  settle({ input: 20, output: 5 });
  expect(() => settle({ input: 1, output: 1 })).toThrow();
  meter.reserve(upper);
  expect(meter.snapshot()).toMatchObject({ calls: 2, tokens: 165, unknown: 1 });
  expect(() => meter.reserve(upper)).toThrow();
});
it("stops on usage overruns and fails closed for invalid rates", () => {
  const rates = { inputPerMillion: 1, outputPerMillion: 3 },
    cap = { calls: 10, tokens: 2000, usd: 1 };
  expect(() => ledger(cap, { ...rates, inputPerMillion: NaN })).toThrow();
  const m = ledger(cap, rates);
  m.reserve({ input: 3, output: 2 })({ input: 4, output: 1 });
  expect(() => m.reserve({ input: 1, output: 1 })).toThrow();
});
it("binds MCP to one capability, sends projected arguments and validates the reply", async () => {
  const callTool = vi
    .fn()
    .mockResolvedValue({ structuredContent: { value: 1 } });
  const job = mcpTool<{ value: number }>(
    { callTool },
    "lookup",
    (d) => ({ id: d.value }),
    (result) => {
      if (
        !result ||
        typeof result !== "object" ||
        !("value" in result) ||
        typeof result.value !== "number"
      )
        throw Error("Invalid data");
      return { value: result.value };
    },
  );
  const run = () =>
    createRun({ ...flow, tools: { job } }, { value: 0 }).start();
  expect((await run()).status).toBe("complete");
  expect(callTool.mock.calls[0][0]).toEqual({
    name: "lookup",
    arguments: { id: 0 },
  });
  for (const bad of [
    { isError: true },
    { content: [{ type: "text", text: "invalid" }] },
    { structuredContent: { value: "1" } },
  ]) {
    callTool.mockResolvedValueOnce(bad);
    expect((await run()).status).toBe("failed");
  }
});
it("does not publish a result if the independent final check disagrees", async () => {
  const evidence = { score: 1, fingerprint: "a", feedback: "" };
  await expect(
    refine(
      {
        plan: () => 0,
        work: async () => 0,
        verify: () => ({ value: 2, evidence }),
        final: () => ({ ...evidence, score: 0 }),
      },
      new AbortController().signal,
      0,
    ),
  ).rejects.toThrow("mismatch");
});
