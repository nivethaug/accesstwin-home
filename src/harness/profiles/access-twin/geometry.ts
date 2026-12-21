import { validate, length, type P, type Plan } from "../../../model";
const eps = 1e-7;
const cross = (a: P, b: P, c: P) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function overlap(a: P, b: P, c: P, d: P) {
  if (Math.abs(cross(a, b, c)) > eps || Math.abs(cross(a, b, d)) > eps)
    return false;
  const k = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? 0 : 1;
  return (
    Math.min(Math.max(a[k], b[k]), Math.max(c[k], d[k])) -
      Math.max(Math.min(a[k], b[k]), Math.min(c[k], d[k])) >
    eps
  );
}
function simple(poly: P[]) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    if (length(a, b) < eps) return false;
    for (let j = i + 1; j < poly.length; j++) {
      const c = poly[j],
        d = poly[(j + 1) % poly.length];
      if (overlap(a, b, c, d)) return false;
      if (j === i + 1 || (!i && j === poly.length - 1)) continue;
      if (
        [0, 1].some(
          (k) =>
            Math.max(a[k], b[k]) + eps < Math.min(c[k], d[k]) ||
            Math.max(c[k], d[k]) + eps < Math.min(a[k], b[k]),
        )
      )
        continue;
      if (
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        return false;
    }
  }
  return true;
}
export function geometryError(raw: Plan) {
  const parsed = validate.safeParse(raw);
  if (!parsed.success) return parsed.error.issues[0].message;
  const p = parsed.data;
  if (p.entrance && !p.doors.some((d) => d.id === p.entrance))
    return "Choose an existing entrance.";
  if (p.boundary && !simple(p.boundary))
    return "Correct the crossing or repeated outline edges.";
  for (const [i, w] of p.walls.entries()) {
    if (p.walls.slice(0, i).some((t) => overlap(w.a, w.b, t.a, t.b)))
      return "Remove duplicate or overlapping wall " + w.id + ".";
  }
  const rooms = new Set<string>();
  for (const r of p.rooms) {
    if (!simple(r.polygon)) return "Correct the polygon for " + r.name + ".";
    const key = r.polygon
      .map((pt) => pt.join(","))
      .sort()
      .join(";");
    if (rooms.has(key)) return "Remove the duplicate room " + r.name + ".";
    rooms.add(key);
  }
}
