import { geometryError } from "../harness/profiles/access-twin/geometry";
import { length, type P, type Plan } from "../model";

// This tolerance is only for floating-point intersection arithmetic. Physical
// gaps are left open, including gaps between independent wall segments.
const eps = 1e-8;
const subtract = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
const key = ([x, y]: P) => `${Math.round(x / eps)},${Math.round(y / eps)}`;

function interior(point: P, polygon: P[]) {
  let inside = false;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (
      Math.abs(cross(subtract(point, a), subtract(b, a))) < eps &&
      point.every(
        (v, k) =>
          v >= Math.min(a[k], b[k]) - eps && v <= Math.max(a[k], b[k]) + eps,
      )
    )
      return false;
    if (
      a[1] > point[1] !== b[1] > point[1] &&
      point[0] < a[0] + ((point[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])
    )
      inside = !inside;
  }
  return inside;
}

// Walls in Plan span their explicit door openings, which are room separators.
// Build only from those full spans, without joining any missing wall segments.
// Existing labelled rooms take precedence over unlabelled topology proposals.
export function enclosedRooms(plan: Plan): Plan["rooms"] {
  if (plan.rooms.length || geometryError(plan)) return [];
  const cuts = plan.walls.map((w) => [w.a, w.b]);
  let intersections = 0;
  for (let i = 0; i < plan.walls.length; i++) {
    const { a, b } = plan.walls[i];
    const r = subtract(b, a);
    for (let j = i + 1; j < plan.walls.length; j++) {
      const { a: c, b: d } = plan.walls[j];
      const s = subtract(d, c);
      const divisor = cross(r, s);
      if (Math.abs(divisor) < eps) continue;
      const t = cross(subtract(c, a), s) / divisor;
      const u = cross(subtract(c, a), r) / divisor;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      if (++intersections > 1000) return [];
      const intersection: P = [a[0] + t * r[0], a[1] + t * r[1]];
      cuts[i].push(intersection);
      cuts[j].push(intersection);
    }
  }

  const points = new Map<string, P>();
  const neighbors = new Map<string, Set<string>>();
  for (const [i, entries] of cuts.entries()) {
    entries.sort(
      (a, b) => length(plan.walls[i].a, a) - length(plan.walls[i].a, b),
    );
    const ids = [
      ...new Set(
        entries.map((p) => {
          const id = key(p);
          if (!points.has(id)) points.set(id, p);
          if (!neighbors.has(id)) neighbors.set(id, new Set());
          return id;
        }),
      ),
    ];
    for (let j = 1; j < ids.length; j++) {
      neighbors.get(ids[j - 1])!.add(ids[j]);
      neighbors.get(ids[j])!.add(ids[j - 1]);
    }
  }

  // Walk each directed edge once, keeping its bounded face to the left.
  const ordered = new Map(
    [...neighbors].map(([id, linked]) => {
      const [x, y] = points.get(id)!;
      const angle = (other: string) => {
        const [u, v] = points.get(other)!;
        return Math.atan2(v - y, u - x);
      };
      return [id, [...linked].sort((a, b) => angle(a) - angle(b))];
    }),
  );
  const visited = new Set<string>();
  const rooms: Plan["rooms"] = [];
  const used = new Set(
    [...plan.walls, ...plan.doors, ...(plan.obstacles ?? [])].map(
      (item) => item.id,
    ),
  );
  let serial = 0;
  for (const [start, linked] of ordered)
    for (const next of linked) {
      let a = start;
      let b = next;
      const vertices: string[] = [];
      while (!visited.has(`${a}:${b}`)) {
        visited.add(`${a}:${b}`);
        vertices.push(a);
        const adjacent = ordered.get(b)!;
        const c =
          adjacent[
            (adjacent.indexOf(a) + adjacent.length - 1) % adjacent.length
          ];
        a = b;
        b = c;
      }
      if (
        a !== start ||
        b !== next ||
        vertices.length < 3 ||
        new Set(vertices).size !== vertices.length
      )
        continue;
      const polygon = vertices.map((id) => points.get(id)!);
      const signedArea =
        polygon.reduce(
          (sum, p, i) => sum + cross(p, polygon[(i + 1) % polygon.length]),
          0,
        ) / 2;
      if (signedArea <= 0.00001) continue;
      // A disconnected wall or inner contour cannot be represented as a simple
      // room polygon. Reject any face that encases such an edge.
      if (
        [...ordered].some(([id, adjacent]) =>
          adjacent.some((other) => {
            const p = points.get(id)!;
            const q = points.get(other)!;
            return interior([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], polygon);
          }),
        )
      )
        continue;
      const corners = polygon.filter(
        (p, i) =>
          Math.abs(
            cross(
              subtract(p, polygon[(i + polygon.length - 1) % polygon.length]),
              subtract(polygon[(i + 1) % polygon.length], p),
            ),
          ) > eps,
      );
      if (corners.length < 3 || corners.length > 100) continue;
      let id: string;
      do {
        id = `enclosed-room-${++serial}`;
      } while (used.has(id));
      const room = {
        id,
        name: `Unlabelled space ${rooms.length + 1}`,
        polygon: corners,
      };
      if (geometryError({ ...plan, rooms: [...rooms, room] })) continue;
      rooms.push(room);
      if (rooms.length === 100) return rooms;
    }
  return rooms;
}
