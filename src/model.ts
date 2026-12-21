import { z } from "zod";
const num = z.number().min(0).max(100),
  point = z.tuple([num, num]);
export type P = z.infer<typeof point>;
export const length = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const provenance = z.enum([
  "estimated",
  "calculated",
  "user-confirmed",
  "unknown",
]);
const id = z.string().min(1).max(80);
const schema = z.object({
  version: z.literal(1),
  units: z.literal("m"),
  name: id,
  w: num.positive(),
  h: num.positive(),
  scale: provenance,
  boundary: z.array(point).min(3).max(150).optional(),
  entrance: id.optional(),
  obstacles: z
    .array(z.object({ id, a: point, b: point, verified: z.boolean() }))
    .max(100)
    .optional(),
  walls: z.array(z.object({ id, a: point, b: point })).max(500),
  doors: z
    .array(
      z.object({
        id,
        wall: id,
        start: num,
        width: num.positive(),
        source: provenance,
      }),
    )
    .max(300),
  rooms: z
    .array(
      z.object({
        id,
        name: id,
        corridor: z.boolean().optional(),
        measuredTurn: num.positive().optional(),
        measuredWidth: num.positive().optional(),
        polygon: z.array(point).min(3).max(100),
      }),
    )
    .max(100),
});
export type Plan = z.infer<typeof schema>;
export function doorWidth(
  p: Plan,
  id: string,
  width: number,
  confirmed = false,
): Plan {
  return {
    ...p,
    doors: p.doors.map((d) =>
      d.id === id
        ? { ...d, width, source: confirmed ? "user-confirmed" : "estimated" }
        : d,
    ),
  };
}
export function appendWall(p: Plan, a: P, b: P): Plan {
  return { ...p, walls: [...p.walls, { id: crypto.randomUUID(), a, b }] };
}
export type Wall = Plan["walls"][number];
export const validate = schema.superRefine((p, ctx) => {
  function err(message: string) {
    ctx.addIssue({ code: "custom", message });
  }
  const ids = [...p.walls, ...p.doors, ...p.rooms, ...(p.obstacles ?? [])].map(
    (x) => x.id,
  );
  if (new Set(ids).size !== ids.length) err("Duplicate identifier");
  if (p.boundary && area(p.boundary) < 0.01)
    err("Outline needs an enclosed area");
  if (p.obstacles?.some((o) => o.a[0] >= o.b[0] || o.a[1] >= o.b[1]))
    err("Invalid obstacle corners");
  if (p.rooms.some((r) => area(r.polygon) < 0.00001))
    err("Room needs an enclosed area");
  if (p.doors.some((d) => !p.walls.some((w) => w.id === d.wall)))
    err("Door needs a wall");
  for (const pt of [
    ...(p.boundary ?? []),
    ...(p.obstacles ?? []).flatMap((o) => [o.a, o.b]),
    ...p.rooms.flatMap((r) => r.polygon),
    ...p.walls.flatMap((w) => [w.a, w.b]),
  ])
    if (pt[0] > p.w || pt[1] > p.h) err("Outside plan");
  for (const w of p.walls) {
    const l = length(w.a, w.b);
    if (l < 0.02) err("Wall too short");
    let cursor = 0;
    for (const d of openings(p, w)) {
      if (d.start < cursor - 1e-7 || d.start + d.width > l + 1e-7)
        err("Opening overlaps or extends beyond wall");
      cursor = d.start + d.width;
    }
  }
});
export function openings(p: Plan, w: Wall) {
  return p.doors
    .filter((d) => d.wall === w.id)
    .sort((a, b) => a.start - b.start);
}
export function at(w: Wall, t: number): P {
  return w.a.map((v, i) => v + ((w.b[i] - v) * t) / length(w.a, w.b)) as P;
}
export function pieces(p: Plan) {
  return p.walls.flatMap((w) => {
    let cursor = 0;
    return [...openings(p, w), { start: length(w.a, w.b), width: 0 }]
      .map((d) => {
        const piece = { a: at(w, cursor), b: at(w, d.start) };
        cursor = d.start + d.width;
        return piece;
      })
      .filter((s) => length(s.a, s.b) > 0.00001);
  });
}
export function area(poly: P[]) {
  return (
    Math.abs(
      poly.reduce((s, [x, y], i) => {
        const [u, v] = poly[(i + 1) % poly.length];
        return s + x * v - y * u;
      }, 0),
    ) / 2
  );
}
export function scalePlan(p: Plan, k: number): Plan {
  const mul = ([x, y]: P) => [x * k, y * k] as P;
  return validate.parse({
    ...p,
    w: p.w * k,
    h: p.h * k,
    scale: "user-confirmed",
    boundary: p.boundary?.map(mul),
    obstacles: p.obstacles?.map((o) => ({
      ...o,
      a: mul(o.a),
      b: mul(o.b),
      verified: false,
    })),
    walls: p.walls.map((w) => ({ ...w, a: mul(w.a), b: mul(w.b) })),
    rooms: p.rooms.map((r) => ({
      ...r,
      measuredTurn: undefined,
      measuredWidth: undefined,
      polygon: r.polygon.map(mul),
    })),
    doors: p.doors.map((d) => ({
      ...d,
      start: d.start * k,
      width: d.width * k,
      source: "calculated",
    })),
  });
}
function sample(n: number) {
  const w = [9, 12.4, 10.4][n],
    h = [6.6, 7.2, 7.6][n],
    x = [5.2, 5.2, 5.8][n],
    y = h - 2.6,
    end = n === 1 ? 9 : w;
  const lines = [
    [0, 0, w, 0],
    [w, 0, w, h],
    [0, h, w, h],
    [0, 0, 0, h],
    [x, 0, x, h],
    [x, y, end, y],
    [0, y, 2.9, y],
    ...(n === 1 ? [[end, 0, end, h]] : []),
  ];
  const rooms: [string, number, number, number, number][] = [
    ["Living room", 0, 0, x, y],
    ["Bedroom", x, 0, end, y],
    ["Kitchen", 0, y, 2.9, h],
    ["Bathroom", x, y, end, h],
    ["Entry", 2.9, y, x, h],
  ];
  if (n === 1) rooms.push(["Bedroom 2", end, 0, w, h]);
  return validate.parse({
    version: 1,
    entrance: "D03",
    units: "m",
    name: ["Compact 1 BHK", "Family 2 BHK", "Open reference home"][n],
    w,
    h,
    scale: "calculated",
    walls: lines.map(([a, b, c, d], i) => ({
      id: "w" + i,
      a: [a, b],
      b: [c, d],
    })),
    doors: [
      [4, y + 0.54, [0.68, 0.64, 1.1][n]],
      [4, y - 1.34, n === 1 ? 0.72 : 1],
      [2, 3.5, n === 2 ? 1.15 : 0.96],
      ...(n === 1 ? [[7, 2, 0.79]] : []),
    ].map(([wall, start, width], i) => ({
      id: "D0" + (i + 1),
      wall: "w" + wall,
      start,
      width,
      source: "calculated",
    })),
    rooms: rooms.map(([name, a, b, c, d], i) => ({
      id: "r" + i,
      name,
      corridor: name === "Entry",
      polygon: [
        [a, b],
        [c, b],
        [c, d],
        [a, d],
      ],
    })),
  });
}
export const samples = [0, 1, 2].map(sample);
