import { z } from "zod";
import { length, validate, type Plan } from "../model";
import { geometryError } from "../harness/profiles/access-twin/geometry";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/);
const fraction = z.number().min(0).max(1);
const xy = z.tuple([fraction, fraction]);
const parts = {
  walls: z.array(z.object({ id, a: xy, b: xy }).strict()).max(500),
  doors: z
    .array(z.object({ id, wall: id, start: fraction, end: fraction }).strict())
    .max(300),
  rooms: z
    .array(
      z
        .object({
          id,
          name: z.string().trim().min(1).max(80),
          polygon: z.array(xy).min(3).max(100),
        })
        .strict(),
    )
    .max(100),
};
const schema = z.object(parts).strict();
const patchSchema = schema.extend({ remove: z.array(id).max(12) });
export type Draft = z.infer<typeof schema>;
// A traced room edge can repeat part of a longer wall. Only collapse exact
// axis-aligned containment. Never snap near misses or infer missing lengths.
export function consolidateWalls(d: Draft): Draft {
  const ids = [...d.walls, ...d.rooms, ...d.doors].map((t) => t.id);
  if (new Set(ids).size !== ids.length) throw Error("Duplicate identifier");
  const doors = d.doors.map((t) => ({ ...t }));
  const walls = d.walls.filter((wall, i) => {
    const { a, b } = wall;
    if (a[0] === b[0] && a[1] === b[1])
      return doors.some((t) => t.wall === wall.id);
    const k = a[0] === b[0] ? 1 : 0,
      fixed = 1 - k;
    if (a[fixed] !== b[fixed]) return true;
    const lo = Math.min(a[k], b[k]),
      hi = Math.max(a[k], b[k]);
    const parent = d.walls
      .filter((other, j) => {
        if (other.a[fixed] !== a[fixed] || other.b[fixed] !== a[fixed])
          return false;
        const start = Math.min(other.a[k], other.b[k]),
          end = Math.max(other.a[k], other.b[k]);
        return start <= lo && end >= hi && (start < lo || end > hi || j < i);
      })
      .sort((x, y) => Math.abs(y.a[k] - y.b[k]) - Math.abs(x.a[k] - x.b[k]))[0];
    if (!parent) return true;
    for (const door of doors.filter((t) => t.wall === wall.id)) {
      if (door.start >= door.end) throw Error("Invalid opening");
      const project = (t: number) =>
        (a[k] + t * (b[k] - a[k]) - parent.a[k]) / (parent.b[k] - parent.a[k]);
      const ends = [project(door.start), project(door.end)];
      door.wall = parent.id;
      door.start = Math.min(...ends);
      door.end = Math.max(...ends);
    }
    return false;
  });
  return schema.parse({ ...d, walls, doors });
}
export function readDraft(value: unknown, base?: Draft): Draft {
  if (!base) return schema.parse(value);
  const patch = patchSchema.parse(value);
  const removed = new Set(patch.remove);
  const all = [...base.walls, ...base.rooms, ...base.doors];
  const edits = [...patch.walls, ...patch.rooms, ...patch.doors];
  const ids = new Set(edits.map((e) => e.id));
  if (
    edits.length + removed.size > 12 ||
    ids.size !== edits.length ||
    patch.remove.some((k) => ids.has(k) || !all.some((e) => e.id === k))
  )
    throw Error("Invalid patch");
  function merge<T extends { id: string }>(old: T[], changes: T[]) {
    for (const item of changes)
      if (
        all.some((v) => v.id === item.id) &&
        !old.some((v) => v.id === item.id)
      )
        throw Error("ID changed type");
    return [
      ...old
        .filter((t) => !removed.has(t.id))
        .map((t) => changes.find((c) => t.id === c.id) ?? t),
      ...changes.filter((c) => !old.some((t) => t.id === c.id)),
    ];
  }
  return schema.parse({
    walls: merge(base.walls, patch.walls),
    doors: merge(base.doors, patch.doors),
    rooms: merge(base.rooms, patch.rooms),
  });
}
export function canonical(draft: Draft, w: number, h: number): Plan {
  const point = ([x, y]: [number, number]): [number, number] => [x * w, y * h];
  const walls = draft.walls.map(({ id, a, b }) => ({
    id,
    a: point(a),
    b: point(b),
  }));
  if (!walls.length) throw Error("Empty wall set");
  const doors = draft.doors.map(({ id, wall, start, end }) => {
    const axis = walls.find((t) => t.id === wall);
    if (!axis || end <= start) throw Error("Invalid opening");
    const span = length(axis.a, axis.b);
    return {
      id,
      wall,
      start: span * start,
      width: span * (end - start),
      source: "estimated",
    };
  });
  const rooms = draft.rooms.map((r) => ({
    ...r,
    polygon: r.polygon.map(point),
  }));
  const plan = validate.parse({
    version: 1,
    name: "Vision draft",
    units: "m",
    scale: "unknown",
    w,
    h,
    walls,
    doors,
    rooms,
  });
  const error = geometryError(plan);
  if (error) throw Error(error);
  return plan;
}
