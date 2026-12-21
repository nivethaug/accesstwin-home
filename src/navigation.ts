import { type P, type Plan, at, length, pieces } from "./model";
export type Pose = { x: number; y: number; a: number };
export type Chair = { width: number; length: number };
export const standard: Chair = { width: 0.7, length: 1.1 };
export const half = Math.PI / 2;
export function inside(pt: P, poly: P[]) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x, y] = poly[i],
      [u, v] = poly[j];
    if (
      y > pt[1] !== v > pt[1] &&
      pt[0] < x + ((pt[1] - y) * (u - x)) / (v - y)
    )
      yes = !yes;
  }
  return yes;
}
function box(x: number, y: number, a: number, l: number, w: number) {
  return { x, y, u: Math.cos(a), v: Math.sin(a), l: l / 2, w: w / 2 };
}
type Box = ReturnType<typeof box>;
// Separating axes of the chair and the obstacle. Touching faces are allowed.
function overlap(c: Box, b: Box) {
  const x = b.x - c.x,
    y = b.y - c.y,
    cos = Math.abs(c.u * b.u + c.v * b.v),
    sin = Math.abs(c.u * b.v - c.v * b.u);
  return (
    Math.abs(x * c.u + y * c.v) + 1e-8 < c.l + b.l * cos + b.w * sin &&
    Math.abs(y * c.u - x * c.v) + 1e-8 < c.w + b.l * sin + b.w * cos &&
    Math.abs(x * b.u + y * b.v) + 1e-8 < b.l + c.l * cos + c.w * sin &&
    Math.abs(y * b.u - x * b.v) + 1e-8 < b.w + c.l * sin + c.w * cos
  );
}
export function edge(a: P, b: P, thickness = 0.13) {
  return box(
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
    Math.atan2(b[1] - a[1], b[0] - a[0]),
    length(a, b),
    thickness,
  );
}
export function edges(poly: P[]) {
  return poly.map((v, i) => edge(v, poly[(i + 1) % poly.length], 0));
}
export function solids(p: Plan) {
  return [
    ...pieces(p).map((w) => edge(w.a, w.b)),
    ...(p.obstacles ?? [])
      .filter((o) => o.verified)
      .map(({ a, b }) =>
        box(
          (a[0] + b[0]) / 2,
          (a[1] + b[1]) / 2,
          0,
          Math.abs(b[0] - a[0]),
          Math.abs(b[1] - a[1]),
        ),
      ),
  ];
}
export function distance(b: Box, x: number, y: number) {
  const dx = x - b.x,
    dy = y - b.y;
  return Math.hypot(
    Math.max(0, Math.abs(dx * b.u + dy * b.v) - b.l),
    Math.max(0, Math.abs(dy * b.u - dx * b.v) - b.w),
  );
}
export function world(p: Plan, c: Chair) {
  const objects = solids(p),
    boundary = p.boundary ? edges(p.boundary) : [];
  function fits(q: Pose, extraLength = 0, pad = 0) {
    const t = box(
      q.x,
      q.y,
      q.a,
      c.length + extraLength + 2 * pad,
      c.width + 2 * pad,
    );
    const x = Math.abs(t.u) * t.l + Math.abs(t.v) * t.w,
      y = Math.abs(t.v) * t.l + Math.abs(t.u) * t.w;
    return (
      q.x >= x &&
      q.x <= p.w - x &&
      q.y >= y &&
      q.y <= p.h - y &&
      (!p.boundary ||
        (inside([q.x, q.y], p.boundary) &&
          !boundary.some((b) => overlap(t, b)))) &&
      !objects.some((b) => overlap(t, b))
    );
  }
  function move(q: Pose, travel: number, turn: number) {
    const a = q.a + turn;
    if (turn) {
      const radius = Math.hypot(c.width, c.length) / 2;
      if (
        travel === 0 &&
        q.x >= radius &&
        q.y >= radius &&
        p.w - q.x >= radius &&
        p.h - q.y >= radius &&
        !boundary.some((b) => distance(b, q.x, q.y) < radius) &&
        !objects.some((b) => distance(b, q.x, q.y) < radius)
      )
        return { ...q, a };
      const n = Math.ceil(Math.abs(turn) / 0.025),
        step = turn / n;
      // A padded midpoint rectangle covers the rotating corners for each interval.
      for (let i = 0; i < n; i++)
        if (
          !fits(
            { ...q, a: q.a + step * (i + 0.5) },
            0,
            (Math.hypot(c.width, c.length) * Math.abs(step)) / 4,
          )
        )
          return q;
    }
    const dx = travel * Math.cos(a),
      dy = travel * Math.sin(a);
    return fits({ a, x: q.x + dx / 2, y: q.y + dy / 2 }, Math.abs(travel))
      ? { a, x: q.x + dx, y: q.y + dy }
      : q;
  }
  return { fits, move };
}
export function doorCenter(p: Plan, d: Plan["doors"][number]) {
  return at(
    p.walls.find((w) => w.id === d.wall)!,
    d.start + d.width / 2,
  );
}
export function bounds(poly: P[]) {
  const x = poly.map((pt) => pt[0]),
    y = poly.map((pt) => pt[1]);
  return {
    x: Math.min(...x),
    y: Math.min(...y),
    u: Math.max(...x),
    v: Math.max(...y),
  };
}
export function routeMap(p: Plan, c: Chair, requireOutline = false) {
  const field = world(p, c),
    routes = new Map<string, Pose[]>();
  const door = p.doors.find((d) => d.id === p.entrance);
  function fail(reason: string) {
    return { routes, start: undefined as Pose | undefined, reason, field };
  }
  if (p.scale === "unknown" || p.scale === "estimated")
    return fail("Calibrate the plan first.");
  if (requireOutline && !p.boundary)
    return fail("Trace the exterior outline in 2D first.");
  if (!door) return fail("Choose an entrance opening.");
  if (door.width < c.width)
    return fail("The entrance is narrower than this chair.");
  const wall = p.walls.find((w) => w.id === door.wall)!,
    [cx, cy] = doorCenter(p, door);
  if (p.boundary && !edges(p.boundary).some((b) => distance(b, cx, cy) < 0.22))
    return fail("Select a door on the exterior outline.");
  const normal =
    Math.atan2(wall.b[1] - wall.a[1], wall.b[0] - wall.a[0]) + half;
  const start = [normal, normal + Math.PI]
    .map((a) => ({
      x: cx + (c.length / 2 + 0.09) * Math.cos(a),
      y: cy + (c.length / 2 + 0.09) * Math.sin(a),
      a: Math.atan2(Math.sin(a), Math.cos(a)),
    }))
    .find((q) => field.fits(q));
  if (!start)
    return fail(
      "No space to start inside the entrance. Check the footprint and obstacles.",
    );
  if (Math.abs(Math.sin(start.a * 2)) > 0.0001)
    return {
      routes,
      start,
      reason: "Use manual driving for an angled entrance.",
      field,
    };
  if (p.walls.length > 200 || p.doors.length > 80 || p.rooms.length > 40)
    return {
      routes,
      start,
      reason: "Simplify the plan for automatic routing.",
      field,
    };
  const step = Math.max(0.2, p.w / 90, p.h / 90);
  function axis(j: 0 | 1, max: number, origin: number) {
    const keys = [origin, ...p.doors.map((d) => doorCenter(p, d)[j])];
    for (let t = step; t < max; t += step)
      if (!keys.some((x) => Math.abs(x - t) < 0.025)) keys.push(t);
    return [...new Set(keys)].sort((a, b) => a - b);
  }
  const xs = axis(0, p.w, start.x),
    ys = axis(1, p.h, start.y);
  // Search forward/reverse and in-place quarter turns. Keep the closest safe pose to each room center.
  const index = (x: number, y: number, a: number) =>
    (x * ys.length + y) * 4 + (((Math.round(a / half) % 4) + 4) % 4);
  const queue = [
      { q: start, i: xs.indexOf(start.x), j: ys.indexOf(start.y), prev: -1 },
    ],
    seen = new Set([index(queue[0].i, queue[0].j, start.a)]);
  const targets = p.rooms.map((r) => {
    const { x, y, u, v } = bounds(r.polygon);
    return {
      r,
      x: (x + u) / 2,
      y: (y + v) / 2,
      best: Infinity,
      id: -1,
      lines: edges(r.polygon),
    };
  });
  const pivot = new Map<number, boolean>();
  for (let k = 0; k < queue.length; k++) {
    const { q, i, j } = queue[k];
    for (const t of targets) {
      const score = (q.x - t.x) ** 2 + (q.y - t.y) ** 2;
      if (
        score < t.best &&
        inside([q.x, q.y], t.r.polygon) &&
        !t.lines.some((b) => overlap(box(q.x, q.y, q.a, c.length, c.width), b))
      ) {
        t.best = score;
        t.id = k;
      }
    }
    for (const dir of [-1, 1]) {
      const horizontal = Math.abs(Math.cos(q.a)) > 0.5;
      const u = i + (horizontal ? dir : 0),
        v = j + (horizontal ? 0 : dir);
      if (xs[u] !== undefined && ys[v] !== undefined) {
        const id = index(u, v, q.a);
        if (!seen.has(id)) {
          const moved = field.move(
            q,
            (xs[u] - q.x) * Math.cos(q.a) + (ys[v] - q.y) * Math.sin(q.a),
            0,
          );
          if (moved !== q) {
            seen.add(id);
            queue.push({
              q: { x: xs[u], y: ys[v], a: q.a },
              i: u,
              j: v,
              prev: k,
            });
          }
        }
      }
      const a = q.a + half * dir,
        turnId = index(i, j, a);
      if (seen.has(turnId)) continue;
      const key = index(i, j, dir === 1 ? q.a : a) & ~2;
      if (!pivot.has(key)) pivot.set(key, field.move(q, 0, dir * half) !== q);
      if (pivot.get(key)) {
        seen.add(turnId);
        queue.push({ q: { ...q, a }, i, j, prev: k });
      }
    }
  }
  for (const t of targets)
    if (t.id >= 0) {
      const path: Pose[] = [];
      for (let n = t.id; n >= 0; n = queue[n].prev) path.push(queue[n].q);
      routes.set(t.r.id, path.reverse());
    }
  return { routes, start, reason: "", field };
}
export function blocked(p: Plan, id: string, c: Chair) {
  const r = p.rooms.find((r) => r.id === id);
  if (!r) return "Draw a destination room in 2D.";
  const narrow = p.doors.find((d) => {
    const [x, y] = doorCenter(p, d);
    return (
      d.width < c.width && edges(r.polygon).some((b) => distance(b, x, y) < 0.1)
    );
  });
  return narrow
    ? narrow.id +
        " is " +
        Math.round(narrow.width * 1000) +
        " mm wide. The chair needs " +
        Math.round(c.width * 1000) +
        " mm."
    : "No route found. Check connecting doors, obstacles and space for a quarter turn. Angled or tight paths may need manual driving.";
}
