import { it, expect } from "vitest";
import { samples, type Plan } from "../../../model";
import { standard, routeMap } from "../../../navigation";
import { accessRun } from "./workflow";
import { simulationError, verificationError } from "./gates";
import { geometryError } from "./geometry";
import type { Stage } from "./policies";

for (const [i, plan] of samples.entries()) {
  it(
    "runs " + plan.name + " through every required stage without AutoFix",
    async () => {
      const run = accessRun({ plan, fixture: true }),
        steps: Stage[] = [];
      run.subscribe((e) => {
        if (e.type === "stage") steps.push(e.state.stage);
      });
      const state = await run.start();
      expect(state.status, state.message).toBe("complete");
      expect(steps).toEqual([
        "IMPORT",
        "EXTRACT",
        "VALIDATE",
        "CORRECT",
        "CONFIRM",
        "GENERATE",
        "SIMULATE",
        "ANALYZE",
        "VERIFY",
      ]);
      expect(state.data.nav?.routes.size).toBe([4, 5, 5][i]);
      expect(state.data.generated?.length).toBeGreaterThan(0);
      expect(state.data.findings?.length).toBeGreaterThan(0);
      expect(state.data.proposal).toBeUndefined();
    },
  );
}
const plan = samples[0];
it("rejects invalid geometry before generating a twin", async () => {
  for (const bad of [
    {
      ...plan,
      walls: [
        ...plan.walls,
        { ...plan.walls[0], id: "dup", a: plan.walls[0].b, b: plan.walls[0].a },
      ],
    },
    { ...plan, doors: [{ ...plan.doors[0], width: 30 }] },
    { ...plan, rooms: [...plan.rooms, { ...plan.rooms[0], id: "dup" }] },
    {
      ...plan,
      rooms: [
        {
          ...plan.rooms[0],
          polygon: [
            [0, 0],
            [3, 3],
            [3, 0],
            [0, 2],
          ],
        },
      ],
    },
    { ...plan, units: "ft" },
    { ...plan, entrance: "none" },
  ]) {
    const state = await accessRun({ plan: bad as Plan, fixture: true }).start();
    expect(state).toMatchObject({ status: "failed", stage: "VALIDATE" });
    expect(state.data.generated).toBeUndefined();
  }
});
it("recovers from detector failure via manual tracing and revalidates corrections", async () => {
  const run = accessRun(
    {
      plan: { ...plan, walls: [], doors: [], rooms: [], entrance: undefined },
      fixture: false,
      image: "local",
    },
    {
      provider: {
        extract: async () => {
          throw Error("unavailable");
        },
      },
    },
  );
  expect(await run.start()).toMatchObject({
    stage: "EXTRACT",
    status: "paused",
    retries: 1,
  });
  expect(await run.resume({ kind: "manual" })).toMatchObject({
    stage: "CORRECT",
    status: "paused",
  });
  expect(
    (await run.resume({ kind: "correct", plan: { ...plan, walls: [] } }))
      .status,
  ).toBe("paused");
  const traced: Plan = {
    ...plan,
    scale: "user-confirmed",
    boundary: [
      [0, 0],
      [9, 0],
      [9, 6.6],
      [0, 6.6],
    ],
  };
  expect(await run.resume({ kind: "correct", plan: traced })).toMatchObject({
    stage: "CONFIRM",
    status: "paused",
  });
  const done = await run.resume({ kind: "confirm" });
  expect(done.status, done.message).toBe("complete");
  expect(done.data.findings?.every((f) => f.status === "MEASURE")).toBe(true);
});
it("does not promote provider geometry or unknown scale through approval", async () => {
  const raw: Plan = {
    ...plan,
    scale: "unknown",
    boundary: [
      [0, 0],
      [9, 0],
      [9, 6.6],
      [0, 6.6],
    ],
  };
  const run = accessRun(
    { plan: raw, fixture: false, image: "local" },
    {
      provider: {
        extract: async () => ({
          ...plan,
          doors: plan.doors.map((d) => ({ ...d, source: "user-confirmed" })),
          rooms: plan.rooms.map((r) => ({ ...r, measuredTurn: 2 })),
        }),
      },
    },
  );
  const paused = await run.start();
  expect(paused.stage).toBe("CONFIRM");
  expect(paused.data.plan.doors[0].source).toBe("estimated");
  expect(paused.data.plan.rooms[0].measuredTurn).toBeUndefined();
  expect((await run.resume({ kind: "confirm" })).status).toBe("paused");
});
it("rejects blocked starts, shortcuts through walls and wrong destinations", async () => {
  const nav = routeMap(plan, standard);
  const path = nav.routes.get("r0")!;
  const wrong = { ...nav, routes: new Map([["r3", path]]) };
  expect(simulationError(plan, standard, wrong)).toBeTruthy();
  expect(
    simulationError(plan, standard, { ...nav, start: undefined }),
  ).toBeTruthy();
  const detached = path.at(-1)!;
  expect(
    simulationError(plan, standard, {
      ...nav,
      start: detached,
      routes: new Map([["r0", [detached]]]),
    }),
  ).toContain("entrance");
  const jump = [nav.start!, { x: 8, y: 2, a: 0 }];
  expect(
    simulationError(plan, standard, {
      ...nav,
      routes: new Map([["r1", jump]]),
    }),
  ).toBeTruthy();
  const result = await accessRun({
    plan,
    fixture: true,
    chair: { ...standard, width: 1.2 },
  }).start();
  expect(result).toMatchObject({ stage: "SIMULATE", status: "failed" });
});
it("verifies a requested widening and rejects stale or unrelated results", async () => {
  const frozen = structuredClone(plan);
  const result = await accessRun({
    plan,
    fixture: true,
    fix: { door: "D01", width: 0.92 },
  }).start();
  expect(result.status, result.message).toBe("complete");
  const data = result.data,
    proposal = data.proposal!;
  expect(plan).toEqual(frozen);
  expect(proposal.gained).toEqual(["r3"]);
  expect(proposal.findings[0].status).toBe("MEASURE");
  expect(
    verificationError({
      ...data,
      proposal: { ...proposal, findings: data.findings! },
    }),
  ).toBeTruthy();
  expect(verificationError({ ...data, plan: proposal.plan })).toBeTruthy();
  expect(geometryError(proposal.plan)).toBeUndefined();
});
it("never reports a navigation improvement for an unchanged set of destinations", async () => {
  const result = await accessRun({
    plan,
    fixture: true,
    fix: { door: "D01", width: 0.69 },
  }).start();
  expect(result).toMatchObject({
    stage: "VERIFY",
    status: "failed",
    message: expect.stringContaining("No new route"),
  });
});

it("discards cancelled extraction even when a provider responds late", async () => {
  let finish!: (p: Plan) => void;
  const run = accessRun(
    { plan, fixture: false, image: "local" },
    {
      provider: {
        extract: () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      },
    },
  );
  const pending = run.start();
  await new Promise<void>((resolve) => {
    run.subscribe((e) => {
      if (e.state.stage === "EXTRACT") resolve();
    });
  });
  run.cancel();
  finish({ ...plan, walls: [] });
  expect((await pending).status).toBe("cancelled");
  expect(run.state.data.plan).toEqual(plan);
});
it("requires user calibration for a non-fixture plan with calculated scale", async () => {
  const input: Plan = {
    ...plan,
    boundary: [
      [0, 0],
      [9, 0],
      [9, 6.6],
      [0, 6.6],
    ],
  };
  const run = accessRun({ plan: input, fixture: false });
  expect(await run.start()).toMatchObject({
    status: "paused",
    stage: "CONFIRM",
  });
  expect((await run.resume({ kind: "confirm" })).status).toBe("paused");
});

it("can explicitly recover a blocked entrance only when the new start and routes verify", async () => {
  const closed = structuredClone(plan);
  closed.doors.find((d) => d.id === closed.entrance)!.width = 0.62;
  expect(
    (await accessRun({ plan: closed, fixture: true }).start()).status,
  ).toBe("failed");
  const run = await accessRun({
    plan: closed,
    fixture: true,
    fix: { door: closed.entrance!, width: 0.96 },
  }).start();
  expect(run.status, run.message).toBe("complete");
  expect(run.data.nav?.start).toBeUndefined();
  expect(run.data.proposal?.nav.start).toBeDefined();
  expect(run.data.proposal?.gained.length).toBeGreaterThan(0);
});
it("keeps manual tracing available after an explicit detection retry", async () => {
  const run = accessRun(
    {
      plan: { ...plan, walls: [], rooms: [], doors: [], entrance: undefined },
      fixture: false,
      image: "local",
    },
    {
      provider: {
        extract: async () => {
          throw Error("failed");
        },
      },
    },
  );
  await run.start();
  expect((await run.resume({ kind: "retry" })).status).toBe("paused");
  expect((await run.resume({ kind: "manual" })).stage).toBe("CORRECT");
});
