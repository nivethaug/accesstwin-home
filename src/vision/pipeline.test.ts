import { expect, it } from "vitest";
import { runVision, correctionContext } from "./pipeline";
import { readDraft, canonical } from "./geometry";
import type { Job } from "./contracts";
import { samples } from "../model";
const line = (y: number) => ({ id: "w1", a: [0.1, y], b: [0.9, y] });
const draft = { walls: [line(0.4)], doors: [], rooms: [] };
const patch = (y: number) => ({ ...draft, walls: [line(y)], remove: [] });
const data = new Uint8ClampedArray(100 * 50 * 4).fill(255);
for (let i = 10; i < 90; i++) data.fill(0, (2500 + i) * 4, (2500 + i) * 4 + 3);
const options = {
  pixels: { data, width: 100, height: 50 },
  render: () => "overlay",
};
const input = { image: "source", plan: samples[0] };
const signal = new AbortController().signal;
it("consolidates contained wall fragments only in assisted mode and retains physical door endpoints", async () => {
  const raw = {
    walls: [
      { id: "short", a: [0.5, 0.5], b: [0.25, 0.5] },
      { id: "mid", a: [0.25, 0.5], b: [0.75, 0.5] },
      { id: "zero", a: [0.75, 0.5], b: [0.75, 0.5] },
      { id: "long", a: [0, 0.5], b: [1, 0.5] },
    ],
    doors: [{ id: "d", wall: "short", start: 0.2, end: 0.6 }],
    rooms: [],
  };
  await expect(
    runVision(input, async () => raw, signal, { ...options, corrections: 0 }),
  ).rejects.toThrow();
  const result = await runVision(
    input,
    async (job) =>
      job.images.length === 1 ? raw : { ...draft, walls: [], remove: [] },
    signal,
    options,
  );
  expect(result.consolidated).toBe(3);
  expect(result.best.walls.map((w) => w.id)).toEqual(["long"]);
  expect(result.best.doors[0].start).toBeCloseTo(0.35 * input.plan.w);
  expect(result.best.doors[0].width).toBeCloseTo(0.1 * input.plan.w);
  expect(result.best.doors[0].source).toBe("estimated");
  expect(raw.doors[0].wall).toBe("short");
});
it("does not guess partial overlaps or hide conflicting openings", async () => {
  const base = {
    ...draft,
    walls: [line(0.5), { id: "other", a: [0.4, 0.5], b: [1, 0.5] }],
  };
  await expect(
    runVision(input, async () => base, signal, options),
  ).rejects.toThrow(/overlapping/);
  const repeated = {
    ...draft,
    walls: [line(0.5), { ...line(0.5), id: "other" }],
    doors: ["w1", "other"].map((wall) => ({
      wall,
      id: wall + "d",
      start: 0.2,
      end: 0.5,
    })),
  };
  await expect(
    runVision(input, async () => repeated, signal, options),
  ).rejects.toThrow(/overlap/);
});
it("uses wall fractions after aspect correction, and rejects metric claims and invalid coordinates", () => {
  const d = readDraft({
    ...draft,
    walls: [{ id: "w1", a: [0, 0], b: [1, 1] }],
    doors: [{ id: "d1", wall: "w1", start: 0.25, end: 0.5 }],
  });
  const p = canonical(d, 8, 6);
  expect(p.doors[0]).toMatchObject({
    start: 2.5,
    width: 2.5,
    source: "estimated",
  });
  expect(p.scale).toBe("unknown");
  expect(() => readDraft({ ...draft, walls: [line(2)] })).toThrow();
  expect(() => readDraft({ ...draft, scale: "user-confirmed" })).toThrow();
  expect(() => readDraft({ ...draft, remove: ["unknown"] }, d)).toThrow();
  expect(() =>
    canonical(
      readDraft({
        ...draft,
        doors: d.doors.map((door) => ({ ...door, wall: "fake" })),
      }),
      8,
      6,
    ),
  ).toThrow();
});
it("retains the best valid draft instead of a regression on the final round", async () => {
  const jobs: Job[] = [];
  const result = await runVision(
    input,
    async (job) => {
      jobs.push(job);
      return [draft, patch(0.5), patch(0.8)][jobs.length - 1];
    },
    signal,
    options,
  );
  expect(result.history.map((p) => p.outcome)).toEqual([
    "accepted",
    "accepted",
    "rejected",
  ]);
  expect(jobs[1].images).toEqual(["source", "overlay"]);
  expect(jobs.map((j) => j.effort)).toEqual(["standard", "low", "low"]);
  expect(result.first.walls[0].a[1]).toBeCloseTo(0.4 * input.plan.h);
  expect(result.best.walls[0].a[1]).toBeCloseTo(0.5 * input.plan.h);
});
it("rejects invalid corrections, then recovers from provider failure using the validated draft", async () => {
  let calls = 0;
  const result = await runVision(
    input,
    async () => {
      calls++;
      if (calls === 1) return draft;
      if (calls === 2)
        return {
          ...patch(0.5),
          walls: [line(0.5), { ...line(0.5), id: "other" }],
        };
      throw Error("cut");
    },
    signal,
    options,
  );
  expect(result.best).toEqual(result.first);
  expect(result.history.map((p) => p.outcome)).toEqual([
    "accepted",
    "rejected",
    "interrupted",
  ]);
});
it("stops repetitive proposals and skips compaction overflow without another call", async () => {
  const result = await runVision(
    input,
    async (j) => (j.images.length === 1 ? draft : patch(0.4)),
    signal,
    options,
  );
  expect(result.history.map((p) => p.outcome)).toEqual([
    "accepted",
    "repeated",
  ]);
  expect(
    correctionContext(
      { ...readDraft(draft), walls: Array(800).fill(line(0)) },
      "x",
    ),
  ).toBeUndefined();
});
it("skips optional correction calls on single pass and does not recover cancelled results", async () => {
  const once = await runVision(input, async () => draft, signal, {
    ...options,
    corrections: 0,
  });
  expect(once.history).toHaveLength(1);
  const ctrl = new AbortController();
  await expect(
    runVision(
      input,
      async (job) => {
        if (job.images.length === 2) ctrl.abort();
        return draft;
      },
      ctrl.signal,
      options,
    ),
  ).rejects.toThrow();
});
