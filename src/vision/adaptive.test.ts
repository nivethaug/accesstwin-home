import { afterEach, expect, it, vi } from "vitest";
import { type Plan, type P, validate } from "../model";
import { geometryError } from "../harness/profiles/access-twin/geometry";
import { localDetector } from "../harness/profiles/access-twin/tools";
import {
  compare,
  evaluate,
  insertDoor,
  moveEnd,
  project,
  priorityIssues,
  screenOpenings,
  review,
  snap,
} from "./adaptive";
import { raster, type Raster } from "./overlay";
import { segmentationProvider } from "./segment";

vi.mock("./overlay", async (original) => ({
  ...(await original<typeof import("./overlay")>()),
  raster: vi.fn(),
}));
vi.mock("./segment", () => ({ segmentationProvider: vi.fn() }));

function plan(y = 5): Plan {
  return {
    version: 1,
    name: "Synthetic plan",
    units: "m",
    w: 10,
    h: 10,
    scale: "unknown",
    walls: [{ id: "wall", a: [1, y], b: [9, y] }],
    doors: [],
    rooms: [],
  };
}
function evidence(): Raster {
  const data = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  for (let x = 10; x < 90; x++) {
    if (x >= 45 && x < 55) continue;
    const offset = (50 * 100 + x) * 4;
    data.fill(0, offset, offset + 3);
  }
  return { data, width: 100, height: 100 };
}
afterEach(() => vi.restoreAllMocks());

it("ranks aligned geometry above displaced walls and rejects invalid and empty candidates", () => {
  const good = evaluate("Aligned", plan(), evidence());
  const bad = evaluate("Displaced", plan(2), evidence());
  expect(good.score).toBeGreaterThan(bad.score);
  expect(good.plan).toEqual(plan());
  const overlap = plan();
  overlap.walls.push({ ...overlap.walls[0], id: "duplicate" });
  expect(evaluate("Invalid", overlap, evidence())).toMatchObject({
    score: -1,
    reason: expect.stringMatching(/overlapping/i),
  });
  const empty = evaluate("Empty", { ...plan(), walls: [] }, evidence());
  expect(empty.score).toBe(-1);
  expect(empty.plan).toBeUndefined();
});

it("compares independent extraction results with current geometry and retains estimated provenance", async () => {
  vi.mocked(raster).mockResolvedValue(evidence() as ImageData);
  const local = plan(2);
  const segment = plan();
  segment.scale = "user-confirmed";
  segment.doors.push({
    id: "door",
    wall: "wall",
    start: 3.5,
    width: 1,
    source: "user-confirmed",
  });
  const extract = vi.spyOn(localDetector, "extract").mockResolvedValue(local);
  const hint = {
    kind: "window" as const,
    x: 0.7,
    y: 0.5,
    width: 0.1,
    height: 0.01,
  };
  vi.mocked(segmentationProvider).mockImplementation((_, hints) => ({
    managed: true,
    extract: async () => {
      hints?.([hint]);
      return segment;
    },
  }));

  const current = plan(3);
  const result = await compare(
    current,
    "synthetic",
    true,
    new AbortController().signal,
  );
  expect(result.choices.map((c) => c.label)).toEqual([
    "Current plan",
    "Local detector",
    "U-Net",
  ]);
  expect(result.best?.label).toBe("U-Net");
  expect(result.best?.plan?.scale).toBe("unknown");
  expect(result.best?.plan?.doors[0].source).toBe("estimated");
  expect(result.hints).toEqual([hint]);
  expect(extract.mock.calls[0][0].plan.walls).toEqual([]);
  expect(current).toEqual(plan(3));
  expect(segment.doors[0].source).toBe("user-confirmed");
});

it("retains a failed provider reason and propagates cancelled comparisons", async () => {
  vi.mocked(raster).mockResolvedValue(evidence() as ImageData);
  vi.spyOn(localDetector, "extract").mockRejectedValue(Error("Unavailable"));
  const result = await compare(
    plan(),
    "synthetic",
    false,
    new AbortController().signal,
  );
  expect(result.choices).toHaveLength(2);
  expect(result.choices[1]).toMatchObject({
    score: -1,
    reason: expect.any(String),
  });
  expect(result.best).toBeUndefined();

  const controller = new AbortController();
  controller.abort();
  await expect(
    compare(plan(), "synthetic", false, controller.signal),
  ).rejects.toThrow();
});

it("suggests deduplicated opening hints and rival doors, loose ends and unsupported room edges", () => {
  const current = plan();
  current.doors = [
    { id: "present", wall: "wall", start: 1.5, width: 1, source: "estimated" },
  ];
  current.walls.push({ id: "vertical", a: [9.2, 4], b: [9.2, 6] });
  current.rooms.push({
    id: "room",
    name: "Room",
    polygon: [
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 2],
    ],
  });
  const rival = plan();
  rival.doors.push({
    id: "rival",
    wall: "wall",
    start: 5.5,
    width: 1,
    source: "estimated",
  });
  const issues = review(
    current,
    [
      { kind: "door", x: 0.3, y: 0.5, width: 0.1, height: 0.01 },
      { kind: "window", x: 0.5, y: 0.5, width: 0.1, height: 0.01 },
      { kind: "window", x: 0.5, y: 0.5, width: 0.1, height: 0.01 },
      { kind: "door", x: 0.5, y: 0.1, width: 0.1, height: 0.01 },
    ],
    [rival],
    evidence(),
  );
  const openings = issues.filter(
    (i) => i.kind === "Window?" || i.kind === "Missing door",
  );
  expect(openings).toEqual([
    { kind: "Window?", point: [5, 5], width: 1, id: "wall" },
    { kind: "Missing door", point: [7, 5], width: 1, id: "wall" },
  ]);
  expect(issues).toContainEqual({
    kind: "Loose end",
    point: [9, 5],
    target: [9.2, 5],
    id: "wall",
    end: "b",
  });
  expect(issues).toContainEqual(
    expect.objectContaining({ kind: "Room edge", id: "room" }),
  );
});

it("snaps to nearby endpoints before wall interiors, respects exclusion, and clamps projection", () => {
  const p = plan();
  expect(snap(p, [1.04, 5.03])).toEqual([1, 5]);
  expect(snap(p, [4, 5.04])).toEqual([4, 5]);
  const distant: P = [4, 5.4];
  expect(snap(p, distant)).toEqual(distant);
  expect(snap(p, [4, 5.04], "wall")).toEqual([4, 5.04]);
  expect(project(p.walls[0], [10, 5])).toMatchObject({
    point: [9, 5],
    t: 8,
    gap: 1,
  });
});

it("inserts nonoverlapping estimated doors and preserves confirmed centers when shortening a wall", () => {
  const p = plan();
  const withDoor = insertDoor(p, [5, 5], 1.2);
  expect(withDoor.doors[0]).toMatchObject({
    wall: "wall",
    start: 3.4,
    width: 1.2,
    source: "estimated",
  });
  expect(p.doors).toEqual([]);
  expect(() => insertDoor(withDoor, [5, 5], 0.5)).toThrow(/already an opening/);
  expect(() => insertDoor(p, [5, 7])).toThrow(/Select a wall/);
  const atEnd = insertDoor(withDoor, [8.9, 5], 2);
  expect(atEnd.doors[1]).toMatchObject({ start: 6, width: 2 });
  expect(validate.safeParse(atEnd).success).toBe(true);

  withDoor.doors[0].source = "user-confirmed";
  const moved = moveEnd(withDoor, "wall", "a", [2, 5]);
  expect(moved.doors[0].start).toBeCloseTo(2.4);
  expect(moved.doors[0].source).toBe("user-confirmed");
  expect(geometryError(moved)).toBeUndefined();
  expect(withDoor.walls[0].a).toEqual([1, 5]);
  expect(() => moveEnd(withDoor, "wall", "a", [1, 4])).toThrow(
    /measured opening/,
  );
  expect(() => moveEnd(withDoor, "wall", "a", [9, 5])).toThrow(/too short/);
});

it("retains clear passages and confirmed widths, flagging continuous strokes for review", () => {
  const p = insertDoor(insertDoor(plan(), [5, 5], 1), [3, 5], 1);
  const screened = screenOpenings(p, evidence());
  expect(screened.plan.doors).toEqual([p.doors[0]]);
  expect(screened.pending).toMatchObject([{ kind: "window", x: 0.3 }]);
  expect(p.doors).toHaveLength(2);
  p.doors[1].source = "user-confirmed";
  expect(screenOpenings(p, evidence()).plan).toEqual(p);
  expect(
    review(p, screened.pending, [], evidence()).some((i) => i.doorId),
  ).toBe(false);
});

it("keeps tiny gaps and isolated wall ends available without duplicate snap prompts", () => {
  const p = plan();
  p.walls.push({ id: "next", a: [9.1, 5], b: [9.8, 5] });
  const issues = review(p, [], [], evidence());
  expect(issues.filter((i) => i.target)).toHaveLength(1);
  expect(priorityIssues(issues)).toEqual([]);
  p.walls[1].a = [9.24, 5];
  expect(priorityIssues(review(p, [], [], evidence()))).toHaveLength(1);
});

it("falls back on a cloud timeout and retries only on a fresh comparison", async () => {
  vi.mocked(raster).mockResolvedValue(evidence() as ImageData);
  vi.spyOn(localDetector, "extract").mockResolvedValue(plan(2));
  const extract = vi
    .fn()
    .mockRejectedValueOnce(new DOMException("cold start", "TimeoutError"))
    .mockResolvedValue(plan());
  vi.mocked(segmentationProvider).mockReturnValue({ managed: true, extract });
  const retry = () =>
    compare(
      { ...plan(), walls: [] },
      "synthetic",
      {
        accessToken: "mock",
        endpoint: "https://example.invalid",
        expiresAt: Date.now() + 60000,
      },
      new AbortController().signal,
    );
  const first = await retry();
  expect(first.best?.label).toBe("Local detector");
  expect(first.choices[1].plan).toBeUndefined();
  expect(extract).toHaveBeenCalledTimes(1);
  expect((await retry()).best?.label).toBe("Cloud U-Net");
  expect(extract).toHaveBeenCalledTimes(2);
});

it("does not propose cutting a door through solid ink or double window lines", () => {
  const pixels = evidence();
  const hints = [
    { kind: "door" as const, x: 0.3, y: 0.5, width: 0.1, height: 0.01 },
  ];
  for (const y of [49, 51])
    pixels.data.fill(0, (100 * y + 25) * 4, (100 * y + 35) * 4);
  for (const y of [49, 51])
    for (let x = 25; x < 35; x++) pixels.data[(100 * y + x) * 4 + 3] = 255;
  expect(
    review(plan(), hints, [], pixels).some((i) => i.kind === "Missing door"),
  ).toBe(false);
  pixels.data.fill(255, (100 * 50 + 25) * 4, (100 * 50 + 35) * 4);
  expect(review(plan(), hints, [], pixels)[0].kind).toBe("Window?");
});
