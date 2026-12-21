import { it, expect } from "vitest";
import { samples, validate } from "./model";
import { routeMap, standard, world, half } from "./navigation";
import { audit, defaults, widen } from "./access";
const p = samples[0];
for (const [i, s] of samples.entries()) {
  it("routes home " + i, () => {
    const result = routeMap(s, standard);
    expect(result.routes.size).toBe([4, 5, 5][i]);
    expect(result.routes.has("r3")).toBe(i === 2);
    expect(result.routes.has("r0")).toBe(true);
    for (const path of result.routes.values())
      for (const q of path) expect(result.field.fits(q)).toBe(true);
  });
}
it("reroutes after widening without changing the original", () => {
  const n = widen(p, "D01", 0.92);
  expect(routeMap(n, standard).routes.has("r3")).toBe(true);
  expect(p.doors[0].width).toBe(0.68);
  expect(audit(n, defaults, true)[0].status).toBe("MEASURE");
  expect(() => widen(p, "D01", 3)).toThrow();
});
it("blocks tunneling, exits and corner rotation", () => {
  const { move, fits } = world(p, standard);
  const q = { x: 4, y: 2, a: 0 };
  expect(move(q, 3, 0)).toBe(q);
  expect(fits({ x: 4, y: 6.5, a: half })).toBe(false);
  const near = { x: 0.63, y: 1, a: 0 };
  expect(fits(near)).toBe(true);
  expect(move(near, 0, half)).toBe(near);
});
it("respects verified obstacles and ignores unverified ones", () => {
  const q = { x: 2, y: 2, a: 0 };
  for (const verified of [false, true]) {
    const n = validate.parse({
      ...p,
      obstacles: [{ id: "z", a: [1.9, 1.9], b: [2.2, 2.2], verified }],
    });
    expect(world(n, standard).fits(q)).toBe(!verified);
  }
});
it("keeps physical and rule outcomes independent", () => {
  const n = widen(p, "D01", 0.76);
  n.doors[0].source = "user-confirmed";
  expect(audit(n, defaults)[0].status).toBe("FAIL");
  expect(routeMap(n, standard).routes.has("r3")).toBe(true);
  expect(audit(n, { ...defaults, door: 0.75 })[0].status).toBe("PASS");
});

it("checks swept rotation and translation for every route step", () => {
  for (const plan of samples) {
    const { routes, field } = routeMap(plan, standard);
    for (const route of routes.values()) {
      for (let j = 1; j < route.length; j++) {
        const a = route[j - 1],
          b = route[j];
        const travel =
          Math.cos(a.a) * (b.x - a.x) + Math.sin(a.a) * (b.y - a.y);
        const moved = field.move(a, travel, b.a - a.a);
        expect(moved.x).toBeCloseTo(b.x);
        expect(moved.y).toBeCloseTo(b.y);
        expect(moved.a).toBeCloseTo(b.a);
      }
    }
  }
});
it("collides with the side of an open door when off center", () => {
  const q = { x: 4.3, y: 3.16, a: 0 };
  const field = world(p, standard);
  expect(field.move(q, 1.65, 0).x).toBeCloseTo(5.95);
  const jamb = { ...q, y: 3.37 };
  expect(field.move(jamb, 1.65, 0)).toBe(jamb);
});
it("rejects an undersized entrance and a blocked start", () => {
  expect(routeMap(p, { width: 1, length: 1.1 }).start).toBeUndefined();
  const plan = validate.parse({
    ...p,
    obstacles: [
      { id: "barrier", a: [3.3, 5.25], b: [4.6, 6.51], verified: true },
    ],
  });
  expect(routeMap(plan, standard).start).toBeUndefined();
});
it("does not cross a concave outline or drive outside the entrance", () => {
  const field = world(
    {
      ...p,
      walls: [],
      doors: [],
      boundary: [
        [0, 0],
        [9, 0],
        [9, 6],
        [5, 6],
        [5, 1],
        [4, 1],
        [4, 6],
        [0, 6],
      ],
    },
    standard,
  );
  const q = { x: 2, y: 3, a: 0 };
  expect(field.move(q, 5, 0)).toBe(q);
  const route = routeMap(p, standard);
  expect(route.field.move(route.start!, -1, 0)).toBe(route.start);
  expect(routeMap(p, standard, true).start).toBeUndefined();
});
it("blocks a sharp turn for a long chair and limits diagonal movement", () => {
  const corner = { x: 1, y: 1, a: 0 };
  const field = world(p, { width: 0.7, length: 1.8 });
  expect(field.fits(corner)).toBe(true);
  expect(field.move(corner, 0, half)).toBe(corner);
  const diagonal = world(
    { ...p, walls: [{ id: "wall", a: [1, 1], b: [5, 5] }], doors: [] },
    standard,
  );
  expect(diagonal.fits({ x: 2, y: 2, a: Math.PI / 4 })).toBe(false);
});
it("changes checks with verified corridor and turning measurements", () => {
  const plan = validate.parse({
    ...p,
    rooms: p.rooms.map((r) => ({
      ...r,
      measuredWidth: 0.85,
      measuredTurn: 1.7,
    })),
  });
  const findings = audit(plan, defaults);
  expect(findings.find((f) => f.kind === "corridor")?.status).toBe("FAIL");
  expect(findings.find((f) => f.kind === "turn")?.status).toBe("PASS");
  expect(audit(p, defaults).every((f) => f.status === "MEASURE")).toBe(true);
});
it("accounts for real obstacles across the modeled passage", () => {
  const f = validate.parse({
    ...p,
    obstacles: [
      { id: "case", a: [2.91, 4.12], b: [4.54, 5.02], verified: true },
    ],
  });
  const span = audit(f, defaults, true).find((x) => x.kind === "corridor")!;
  expect(span.value).toBeLessThan(0.7);
  expect(span.status).toBe("FAIL");
});
it("a user-confirmed scale cannot verify extracted openings", () => {
  const n = { ...p, scale: "user-confirmed" as const };
  expect(audit(n, defaults, true)[0].status).toBe("MEASURE");
  expect(routeMap({ ...n, scale: "unknown" }, standard).routes.size).toBe(0);
});
