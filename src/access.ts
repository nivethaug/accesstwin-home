import { type Plan, type P, validate, length } from "./model";
import { bounds, edges, inside, distance, solids } from "./navigation";
export const defaults = { door: 0.81, corridor: 0.92, turn: 1.5 };
export const defaultProposalWidth = 0.92;
export const kinds = { door: "Door", corridor: "Corridor", turn: "Turning circle" };
export type Limits = typeof defaults;
export type Kind = keyof Limits;
export const mm = (m: number) => Math.round(m * 1000);
type Room = Plan["rooms"][number];
export function finding(
  kind: Kind,
  id: string,
  name: string,
  value: number | undefined,
  limit: number,
  source: string,
) {
  const known =
    (source === "Measured" || source === "Fixture") && value !== undefined;
  const status = !known ? "MEASURE" : value! + 1e-7 >= limit ? "PASS" : "FAIL";
  const instruction = {
    door: "Measure the usable gap with the door fully open.",
    turn: "Verify the largest unobstructed turning circle.",
    corridor: "Measure the narrowest clear span along this passage.",
  }[kind];
  return { kind, id, name, value, limit, source, status, instruction };
}
function clearance(r: Room, objects: ReturnType<typeof solids>) {
  const { x, y, u, v } = bounds(r.polygon),
    lines = edges(r.polygon);
  const acrossX = u - x < v - y,
    step = Math.max(0.05, (u - x) / 100, (v - y) / 100);
  let radius = 0,
    span = Infinity;
  // For every transverse slice, measure the widest uninterrupted interval.
  // Turning uses the largest inscribed disk found on the same sample grid.
  const nx = Math.ceil((u - x) / step),
    ny = Math.ceil((v - y) / step);
  const dx = (u - x) / nx,
    dy = (v - y) / ny;
  for (let i = 0; i < (acrossX ? ny : nx); i++) {
    let run = 0,
      longest = 0;
    for (let j = 0; j < (acrossX ? nx : ny); j++) {
      const a = x + ((acrossX ? j : i) + 0.5) * dx,
        b = y + ((acrossX ? i : j) + 0.5) * dy;
      if (!inside([a, b], r.polygon)) {
        run = 0;
        continue;
      }
      let free = Infinity;
      for (const o of objects) free = Math.min(free, distance(o, a, b));
      if (free < 1e-7) {
        run = 0;
        continue;
      }
      run += acrossX ? dx : dy;
      longest = Math.max(run, longest);
      for (const l of lines) free = Math.min(free, distance(l, a, b));
      radius = Math.max(radius, free);
    }
    if (longest > 0) span = Math.min(span, longest);
    else if (i > 1 && i < (acrossX ? ny : nx) - 2) span = 0;
  }
  return { turn: radius * 2, corridor: Number.isFinite(span) ? span : 0 };
}
export function audit(p: Plan, l: Limits, fixture = false) {
  const scaled = p.scale !== "unknown" && p.scale !== "estimated";
  const results = p.doors.map((d) =>
    finding(
      "door",
      d.id,
      d.id,
      scaled ? d.width : undefined,
      l.door,
      !scaled
        ? "Unknown"
        : d.source === "user-confirmed"
          ? "Measured"
          : fixture && d.source === "calculated" && p.scale === "calculated"
            ? "Fixture"
            : "Estimate",
    ),
  );
  const objects = solids(p);
  const trusted =
    fixture &&
    p.scale === "calculated" &&
    p.doors.every(
      (d) => d.source === "calculated" || d.source === "user-confirmed",
    );
  for (const r of p.rooms) {
    const est = scaled ? clearance(r, objects) : undefined;
    for (const kind of (r.corridor || /corridor|hallway|passage/i.test(r.name)
      ? ["corridor", "turn"]
      : ["turn"]) as Kind[]) {
      if (kind === "door") continue;
      const measured = kind === "corridor" ? r.measuredWidth : r.measuredTurn;
      results.push(
        finding(
          kind,
          r.id,
          r.name,
          measured ?? est?.[kind],
          l[kind],
          measured
            ? "Measured"
            : !scaled
              ? "Unknown"
              : trusted
                ? "Fixture"
                : "Estimate",
        ),
      );
    }
  }
  if (!results.some((f) => f.kind === "corridor"))
    results.push(
      finding(
        "corridor",
        "",
        "No passage marked",
        undefined,
        l.corridor,
        "Unknown",
      ),
    );
  return results;
}
export function widen(p: Plan, id: string, width: number): Plan {
  const d = p.doors.find((d) => d.id === id);
  if (!d || width <= d.width) throw Error("Choose a larger width.");
  const wall = p.walls.find((w) => w.id === d.wall)!;
  const others = p.doors.filter((o) => o.wall === d.wall && o !== d);
  let lo = 0,
    hi = length(wall.a, wall.b);
  for (const o of others) {
    if (o.start < d.start) lo = Math.max(lo, o.start + o.width);
    else hi = Math.min(hi, o.start);
  }
  const dx = (wall.b[0] - wall.a[0]) / length(wall.a, wall.b),
    dy = (wall.b[1] - wall.a[1]) / length(wall.a, wall.b);
  const constrain = (pt: P) => {
    const x = pt[0] - wall.a[0],
      y = pt[1] - wall.a[1],
      t = dx * x + dy * y;
    if (Math.abs(x * dy - y * dx) > 0.065) return;
    if (t <= d.start) lo = Math.max(lo, t + 0.065);
    else if (t >= d.start + d.width) hi = Math.min(hi, t - 0.065);
  };
  for (const w of p.walls)
    if (w !== wall) {
      constrain(w.a);
      constrain(w.b);
      const s = (pt: P) => (pt[0] - wall.a[0]) * dy - (pt[1] - wall.a[1]) * dx;
      const a = s(w.a),
        b = s(w.b);
      if (a * b < 0)
        constrain([
          w.a[0] + (a / (a - b)) * (w.b[0] - w.a[0]),
          w.a[1] + (a / (a - b)) * (w.b[1] - w.a[1]),
        ]);
    }
  if (hi - lo < width)
    throw Error("Not enough uninterrupted wall for this opening.");
  const start = Math.min(
    hi - width,
    Math.max(lo, d.start - (width - d.width) / 2),
  );
  if (start > d.start + 1e-6 || start + width < d.start + d.width - 1e-6)
    throw Error("Opening conflicts with a wall junction.");
  return validate.parse({
    ...p,
    doors: p.doors.map((o) =>
      o === d ? { ...o, width, start, source: "estimated" } : o,
    ),
    rooms: p.rooms.map((r) => ({
      ...r,
      measuredTurn: undefined,
      measuredWidth: undefined,
    })),
  });
}
