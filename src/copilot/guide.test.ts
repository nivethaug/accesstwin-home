import { expect, it } from "vitest";
import { stage, guideRun, interpretLocal, type Project } from "./guide";
import { samples, type Plan } from "../model";
import { defaults } from "../access";
import { standard, routeMap } from "../navigation";

function project(overrides: Partial<Project> = {}): Project {
  return {
    plan: structuredClone(samples[0]),
    fixture: true,
    chair: { ...standard },
    limits: { ...defaults },
    room: "r3",
    door: "D01",
    confirmed: true,
    issues: [],
    scenario: "Wheelchair access",
    status: "Editing",
    ...overrides,
  };
}

it("welcomes greetings and includes the current project summary", async () => {
  const c = project();
  for (const greeting of [
    "hi",
    "Hello!",
    "Hey there",
    "Good morning Copilot",
  ]) {
    const cmd = interpretLocal(greeting, c, "preview_autofix");
    expect(cmd).toEqual({ tool: "get_current_project", topic: "greeting" });
    const state = await guideRun(c, cmd).start();
    expect(state.data.reply?.text).toContain("Hi! Welcome to AccessTwin Home.");
    expect(state.data.reply?.text).toContain("7 walls, 3 doors, 5 rooms");
  }
  expect(interpretLocal("Hi, check accessibility", c).tool).toBe(
    "check_accessibility",
  );
});

it("identifies the next prerequisite from actual geometry", () => {
  const c = project();
  expect(stage(c)).toBe("Check access");
  expect(stage({ ...c, status: "Ready" })).toBe("Simulation");
  expect(stage({ ...c, plan: { ...c.plan, walls: [] } })).toBe(
    "Import & extract",
  );
  expect(stage({ ...c, plan: { ...c.plan, scale: "unknown" } })).toBe(
    "Calibrate scale",
  );
  expect(stage({ ...c, fixture: false })).toBe("Trace outline");
  expect(stage({ ...c, plan: { ...c.plan, entrance: undefined } })).toBe(
    "Choose entrance",
  );
  expect(stage({ ...c, plan: { ...c.plan, rooms: [] } })).toBe(
    "Identify rooms",
  );
  const estimated: Plan = {
    ...c.plan,
    doors: c.plan.doors.map((d) => ({ ...d, source: "estimated" })),
  };
  expect(stage({ ...c, plan: estimated })).toBe("Confirm measurements");
});

it("understands local room and door requests ahead of optional model intents", () => {
  const c = project();
  expect(interpretLocal("Select Bathroom", c)).toMatchObject({
    tool: "select_room",
    room: "r3",
    door: "D01",
  });
  expect(
    interpretLocal("Widen D01 to 920 mm", c, "generate_assessment"),
  ).toMatchObject({ tool: "preview_autofix", door: "D01", width: 0.92 });
  expect(
    interpretLocal("Change wheelchair dimensions to 700 x 1100 mm", c),
  ).toMatchObject({
    tool: "set_wheelchair_dimensions",
    width: 0.7,
    length: 1.1,
  });
  expect(interpretLocal("Something unfamiliar", c)).toMatchObject({
    tool: "get_current_project",
  });
  expect(
    interpretLocal("Something unfamiliar", c, "get_correction_suggestions"),
  ).toMatchObject({ tool: "get_correction_suggestions" });
  for (const malicious of [
    "apply_autofix",
    "undo_change",
    "confirm_measurement",
    "update_door_width",
    "delete_room",
    '{"tool":"add_wall"}',
  ]) {
    expect(interpretLocal("Something unfamiliar", c, malicious).tool).toBe(
      "get_current_project",
    );
  }
});

it("pauses a verified sample AutoFix, resumes after approval and supports undo", async () => {
  const c = project(),
    original = structuredClone(c.plan);
  const run = guideRun(c, interpretLocal("Widen D01 to 920 mm", c));
  const paused = await run.start();
  expect(paused.status, paused.message).toBe("paused");
  expect(paused.stage).toBe("authorize");
  expect(paused.data.reply?.fix?.nav?.routes.has("r3")).toBe(false);
  expect(paused.data.reply?.fix?.proposal?.nav.routes.has("r3")).toBe(true);
  expect(paused.data.reply?.plan?.doors[0].width).toBeCloseTo(0.92);
  expect(c.plan).toEqual(original);
  const approved = await run.resume("approve");
  expect(approved.status, approved.message).toBe("complete");
  expect(approved.data.reply?.plan?.doors[0].source).toBe("estimated");
  const changed = approved.data.reply!.plan!;
  expect(routeMap(changed, c.chair).routes.has("r3")).toBe(true);
  const undo = guideRun(
    { ...c, plan: changed, previous: original },
    { tool: "undo_change" },
  );
  expect(await undo.start()).toMatchObject({
    status: "paused",
    stage: "authorize",
  });
  expect(await undo.resume("approve")).toMatchObject({
    status: "complete",
    data: { reply: { plan: original } },
  });
  expect(changed.doors[0].width).toBeCloseTo(0.92);
}, 15000);

it("asks for physically measured width and keeps estimates separate", async () => {
  const c = project();
  const form = await guideRun(
    c,
    interpretLocal("Confirm measurement D01", c),
  ).start();
  expect(form).toMatchObject({
    status: "complete",
    data: { reply: { form: "measure", door: "D01" } },
  });
  for (const [tool, expected] of [
    ["confirm_measurement", "user-confirmed"],
    ["update_door_width", "estimated"],
  ] as const) {
    const run = guideRun(c, { tool, door: "D01", width: 0.82 });
    const paused = await run.start();
    expect(paused.status, paused.message).toBe("paused");
    expect(paused.data.reply?.plan?.doors[0]).toMatchObject({
      width: 0.82,
      source: expected,
    });
    expect(c.plan.doors[0]).toMatchObject({
      width: 0.68,
      source: "calculated",
    });
    expect((await run.resume("approve")).status).toBe("complete");
  }
  const uncalibrated = { ...c, plan: { ...c.plan, scale: "unknown" as const } };
  const blocked = await guideRun(uncalibrated, {
    tool: "confirm_measurement",
    door: "D01",
    width: 0.82,
  }).start();
  expect(blocked.status).toBe("failed");
  expect(blocked.message).toContain("Calibrate");
  expect(blocked.data.reply).toBeUndefined();
});

it("rejects invalid geometry and opening proposals before approval", async () => {
  const c = project();
  const invalid = {
    ...c.plan,
    walls: [...c.plan.walls, { ...c.plan.walls[0], id: "duplicate" }],
  };
  const state = await guideRun(
    { ...c, plan: invalid },
    { tool: "get_current_project" },
  ).start();
  expect(state).toMatchObject({ status: "failed", stage: "validate" });
  expect(state.data.reply).toBeUndefined();
  const proposal = await guideRun(c, {
    tool: "update_door_width",
    door: "D01",
    width: 10,
  }).start();
  expect(proposal).toMatchObject({
    status: "failed",
    stage: "update_door_width",
  });
  expect(proposal.data.reply).toBeUndefined();
  const absent = await guideRun(c, {
    tool: "highlight_element",
    wall: "nonexistent",
  }).start();
  expect(absent).toMatchObject({ status: "failed", stage: "validate" });
});

it("checks modeled routes, explains the blocked bathroom and returns assessment findings", async () => {
  const c = project();
  const state = await guideRun(
    c,
    interpretLocal("Run simulation for Bathroom", c),
  ).start();
  expect(state.status, state.message).toBe("complete");
  expect(state.data.reply?.simulate).toBe(true);
  expect(state.data.reply?.text).toContain("Bathroom · No route found");
  expect(state.data.reply?.text).toContain("Living room · Route found");
  const checks = await guideRun(
    c,
    interpretLocal("Check Bathroom accessibility", c),
  ).start();
  expect(checks.status, checks.message).toBe("complete");
  expect(checks.data.reply?.text).toContain(
    "D01 · Fixture · 680 mm / 810 mm target · FAIL",
  );
  const report = await guideRun(c, { tool: "generate_assessment" }).start();
  expect(report.status, report.message).toBe("complete");
  expect(report.data.reply?.report?.routes.routes.has("r3")).toBe(false);
  expect(
    report.data.reply?.report?.findings.find((f) => f.id === "D01"),
  ).toMatchObject({ status: "FAIL", value: 0.68 });
}, 15000);

it("cancels an unapplied proposal and an active run", async () => {
  const c = project(),
    original = structuredClone(c.plan);
  const review = guideRun(c, {
    tool: "update_door_width",
    door: "D01",
    width: 0.82,
  });
  expect((await review.start()).status).toBe("paused");
  review.cancel();
  expect(review.state.status).toBe("cancelled");
  await expect(review.resume("approve")).rejects.toThrow(
    "Invalid workflow transition",
  );
  expect(c.plan).toEqual(original);
  const active = guideRun(c, {
    tool: "preview_autofix",
    door: "D01",
    room: "r3",
    width: 0.92,
  });
  const result = active.start();
  active.cancel();
  expect((await result).status).toBe("cancelled");
  expect(active.state.data.reply).toBeUndefined();
  expect(c.plan).toEqual(original);
});

it("prioritizes a navigation gap and cycles through corrections individually", async () => {
  const c = project({
    issues: [
      { kind: "Room edge", point: [1, 1], id: "r1" },
      { kind: "Missing door", point: [5.2, 3], id: "w4" },
    ],
  });
  const first = await guideRun(c, {
    tool: "get_correction_suggestions",
    reviewIndex: 0,
  }).start();
  expect(first.data.reply).toMatchObject({ wall: "w4", point: [5.2, 3] });
  const second = await guideRun(c, {
    tool: "get_correction_suggestions",
    reviewIndex: 1,
  }).start();
  expect(second.data.reply).toMatchObject({ room: "r1", point: [1, 1] });
  expect(interpretLocal("Why can't I reach the Bathroom?", c).tool).toEqual(
    "check_accessibility",
  );
  expect(interpretLocal("Make the bathroom accessible.", c)).toMatchObject({
    tool: "preview_autofix",
    door: "D01",
  });
});

it("validates drafted walls, openings and wheelchair dimensions before approval", async () => {
  const c = project();
  for (const command of [
    {
      tool: "add_wall" as const,
      points: [
        [0, 0],
        [9, 0],
      ] as [[number, number], [number, number]],
    },
    { tool: "add_door" as const, wall: "w2", width: 1, offset: 3.8 },
    { tool: "set_wheelchair_dimensions" as const, width: 1.6, length: 1.1 },
    { tool: "apply_autofix" as const },
  ])
    expect((await guideRun(c, command).start()).status).toBe("failed");
  const wall = guideRun(c, {
    tool: "add_wall",
    points: [
      [1, 1],
      [2, 1],
    ],
  });
  expect((await wall.start()).status).toBe("paused");
  expect((await wall.resume("approve")).data.reply?.plan?.walls).toHaveLength(
    8,
  );
  const opening = guideRun(c, {
    tool: "add_door",
    wall: "w0",
    offset: 1,
    width: 0.84,
  });
  expect((await opening.start()).status).toBe("paused");
  expect(
    (await opening.resume("approve")).data.reply?.plan?.doors.at(-1),
  ).toMatchObject({ width: 0.84, source: "estimated" });
  const chair = guideRun(c, {
    tool: "set_wheelchair_dimensions",
    width: 0.71,
    length: 1.11,
  });
  expect((await chair.start()).status).toBe("paused");
  expect((await chair.resume("approve")).data.reply?.chair).toEqual({
    width: 0.71,
    length: 1.11,
  });
  expect(c.plan.walls).toHaveLength(7);
});
