import { at, length, openings, type Plan, type P, type Wall } from "../model";
import { geometryError } from "../harness/profiles/access-twin/geometry";
import { accessRun } from "../harness/profiles/access-twin/workflow";
import {
  localDetector,
  type ExtractionProvider,
} from "../harness/profiles/access-twin/tools";
import { inspect, raster, type Raster } from "./overlay";
import { segmentationProvider, type OpeningHint } from "./segment";
import type { RemoteSession } from "./remote";
import { enclosedRooms } from "./enclosed";

export type Candidate = {
  label: string;
  plan?: Plan;
  score: number;
  wallFit?: number;
  reason: string;
};
export function evaluate(label: string, plan: Plan, pixels: Raster): Candidate {
  const error = geometryError(plan);
  if (error || !plan.walls.length)
    return { label, score: -1, reason: error ?? "No walls found" };
  const evidence = inspect(pixels, plan);
  return {
    label,
    plan,
    score: evidence.score,
    wallFit: evidence.wallFit,
    reason: evidence.feedback,
  };
}

// A closed stroke through most of the opening (e.g. parallel window lines)
// contradicts a clear passage. Keep it as a review pin, never a measured fact.
function strokes(
  p: Plan,
  pixels: Raster,
  w: Wall,
  start: number,
  span: number,
) {
  const { width, height, data } = pixels;
  const radius = Math.max(1, Math.round(Math.max(width, height) / 90));
  const l = length(w.a, w.b);
  const dx = (w.b[0] - w.a[0]) / l,
    dy = (w.b[1] - w.a[1]) / l;
  let lines = 0,
    runs = 0,
    previous = false;
  for (let offset = -radius; offset <= radius; offset++) {
    let ink = 0;
    for (let j = 0; j < 10; j++) {
      const [x, y] = at(w, start + span * (0.23 + j * 0.06));
      const u = Math.floor((x * width) / p.w - offset * dy),
        v = Math.floor((y * height) / p.h + offset * dx);
      if (u < 0 || u >= width || v < 0 || v >= height) continue;
      const k = 4 * (v * width + u);
      if (data[k + 3] > 145 && data[k] + data[k + 1] + data[k + 2] < 410) ink++;
    }
    if (ink >= 8) {
      lines++;
      if (!previous) runs++;
    }
    previous = ink >= 8;
  }
  return { lines, runs };
}
export function screenOpenings(p: Plan, pixels: Raster) {
  const pending: OpeningHint[] = [];
  const doors = p.doors.filter((d) => {
    if (d.source !== "estimated" || p.entrance === d.id) return true;
    const w = p.walls.find((w) => w.id === d.wall)!;
    const { lines } = strokes(p, pixels, w, d.start, d.width);
    if (!lines) return true;
    const center = at(w, d.start + d.width / 2);
    pending.push({
      kind: "window",
      x: center[0] / p.w,
      y: center[1] / p.h,
      width: d.width / p.w,
      height: 0,
    });
    return false;
  });
  return { plan: { ...p, doors }, pending };
}
export async function compare(
  plan: Plan,
  image: string,
  unet: boolean | RemoteSession,
  signal: AbortSignal,
) {
  const pixels = await raster(image);
  signal.throwIfAborted();
  let hints: OpeningHint[] = [];
  const pendingHints: OpeningHint[] = [];
  const base = {
    ...plan,
    walls: [],
    rooms: [],
    doors: [],
    entrance: undefined,
  };
  async function candidate(
    label: string,
    provider: ExtractionProvider,
  ): Promise<Candidate> {
    const run = accessRun(
      { plan: base, fixture: false, image },
      { provider, maxActiveMs: 30000 },
    );
    const stop = () => run.cancel();
    signal.addEventListener("abort", stop, { once: true });
    try {
      const state = await run.start();
      signal.throwIfAborted();
      if (
        state.data.extractionError ||
        state.status === "failed" ||
        state.status === "cancelled"
      )
        return {
          label,
          score: -1,
          reason: state.data.extractionError || state.message,
        };
      let draft = state.data.plan;
      if (!geometryError(draft)) {
        const screened = screenOpenings(draft, pixels);
        draft = screened.plan;
        pendingHints.push(...screened.pending);
      }
      if (!draft.rooms.length)
        draft = { ...draft, rooms: enclosedRooms(draft) };
      return evaluate(label, draft, pixels);
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }
  const calls = [candidate("Local detector", localDetector)];
  if (unet)
    calls.push(
      candidate(
        typeof unet === "object" ? "Cloud U-Net" : "U-Net",
        segmentationProvider(
          () => {},
          (items) => {
            hints = items;
          },
          typeof unet === "object" ? unet : undefined,
        ),
      ),
    );
  const choices = await Promise.all(calls);
  signal.throwIfAborted();
  hints = [...pendingHints, ...hints];
  const best = choices
    .filter((c) => c.plan)
    .sort((a, b) => {
      const fit = b.wallFit! - a.wallFit!;
      // Room bonuses can mask fragmented walls. Break close ties by review load.
      if (Math.abs(fit) > 0.02) return fit;
      const workload = (c: Candidate) =>
        priorityIssues(review(c.plan!, hints, [], pixels)).length +
        Number(!c.plan!.rooms.length);
      return workload(a) - workload(b) || b.score - a.score;
    })[0];
  if (plan.walls.length)
    choices.unshift(evaluate("Current plan", plan, pixels));
  return { choices, hints, best, pixels };
}

export function project(w: Wall, q: P) {
  const l = length(w.a, w.b);
  const t = Math.min(
    l,
    Math.max(
      0,
      ((w.b[0] - w.a[0]) * (q[0] - w.a[0]) +
        (w.b[1] - w.a[1]) * (q[1] - w.a[1])) /
        l,
    ),
  );
  const point = at(w, t);
  return { point, t, gap: length(q, point), wall: w };
}
export function nearest(p: Plan, q: P, exclude?: string) {
  return p.walls
    .filter((w) => w.id !== exclude)
    .map((w) => project(w, q))
    .sort((a, b) => a.gap - b.gap)[0];
}
export function snap(p: Plan, q: P, exclude?: string): P {
  const tolerance = Math.max(p.w, p.h) * 0.012;
  const end = p.walls
    .filter((w) => w.id !== exclude)
    .flatMap((w) => [w.a, w.b])
    .filter((v) => length(v, q) < tolerance)
    .sort((a, b) => length(q, a) - length(q, b))[0];
  const near = nearest(p, q, exclude);
  return end ?? (near && near.gap < tolerance ? near.point : q);
}
export function insertDoor(p: Plan, q: P, width?: number, wall?: string): Plan {
  const host = wall && p.walls.find((w) => w.id === wall);
  const hit = host ? project(host, q) : nearest(p, q);
  if (!hit || hit.gap > Math.max(p.w, p.h) * 0.025)
    throw Error("Select a wall or draw the missing span first.");
  const { t, wall: w } = hit;
  let lo = 0,
    hi = length(w.a, w.b);
  for (const d of openings(p, w)) {
    if (d.start + d.width <= t) lo = d.start + d.width;
    else if (d.start >= t) {
      hi = d.start;
      break;
    } else throw Error("There is already an opening here.");
  }
  const size = Math.min(
    width ?? (p.scale === "unknown" ? p.w * 0.055 : 0.8),
    hi - lo,
  );
  if (size < 0.02) throw Error("Not enough space for an opening.");
  const start = Math.max(lo, Math.min(hi - size, t - size / 2));
  return {
    ...p,
    doors: [
      ...p.doors,
      {
        id: crypto.randomUUID(),
        wall: w.id,
        start,
        width: size,
        source: "estimated",
      },
    ],
  };
}
export function moveEnd(p: Plan, id: string, end: "a" | "b", point: P): Plan {
  const w = p.walls.find((x) => x.id === id)!;
  const next = { ...w, [end]: point };
  if (length(next.a, next.b) < 0.02) throw Error("Wall is too short.");
  const doors = p.doors.map((d) => {
    if (d.wall !== id) return d;
    const center = project(next, at(w, d.start + d.width / 2));
    if (center.gap > 1e-6 && d.source === "user-confirmed")
      throw Error("Moving this wall would relocate a measured opening.");
    return { ...d, start: center.t - d.width / 2 };
  });
  return { ...p, doors, walls: p.walls.map((t) => (t.id === id ? next : t)) };
}
export type Issue = {
  kind: "Missing door" | "Window?" | "Loose end" | "Room edge";
  point: P;
  target?: P;
  id?: string;
  end?: "a" | "b";
  width?: number;
  doorId?: string;
  tinyGap?: boolean;
};
export function priorityIssues(issues: Issue[]) {
  return issues.filter(
    (i) => i.kind !== "Loose end" || (i.target && !i.tinyGap),
  );
}
export function review(
  p: Plan,
  hints: OpeningHint[],
  other: Plan[],
  pixels: Raster,
) {
  const issues: Issue[] = [];
  const unit = Math.max(p.w, p.h);
  const centers = p.doors.map((d) =>
    at(
      p.walls.find((w) => w.id === d.wall)!,
      d.start + d.width / 2,
    ),
  );
  function suggest(point: P, width: number, kind: "Window?" | "Missing door") {
    const hit = nearest(p, point);
    if (
      !hit ||
      hit.gap > unit * 0.023 ||
      width < 0.02 ||
      issues.some(
        (i) =>
          length(i.point, hit.point) < unit * 0.014 ||
          (i.id === hit.wall.id &&
            length(i.point, hit.point) < ((i.width ?? 0) + width) / 2),
      )
    )
      return;
    const existing = openings(p, hit.wall).find(
      (d) => Math.abs(d.start + d.width / 2 - hit.t) < (width + d.width) / 2,
    );
    if (existing) {
      if (
        kind === "Window?" &&
        existing.source === "estimated" &&
        Math.abs(existing.start + existing.width / 2 - hit.t) <
          existing.width / 2
      )
        issues.push({
          point: hit.point,
          kind,
          id: hit.wall.id,
          doorId: existing.id,
        });
      return;
    }
    if (
      centers.some((c) => length(c, hit.point) < unit * 0.018) ||
      Math.min(hit.t, length(hit.wall.a, hit.wall.b) - hit.t) < width * 0.25
    )
      return;
    if (kind === "Missing door") {
      const { lines, runs } = strokes(
        p,
        pixels,
        hit.wall,
        hit.t - width / 2,
        width,
      );
      if (runs > 1) kind = "Window?";
      else if (lines >= 3) return;
    }
    issues.push({ point: hit.point, width, kind, id: hit.wall.id });
  }
  for (const h of [...hints].sort(
    (a, b) => Number(b.kind === "window") - Number(a.kind === "window"),
  ))
    suggest(
      [h.x * p.w, h.y * p.h],
      Math.max(h.width * p.w, h.height * p.h),
      h.kind === "window" ? "Window?" : "Missing door",
    );
  for (const rival of other)
    for (const d of rival.doors) {
      const [x, y] = at(
        rival.walls.find((w) => w.id === d.wall)!,
        d.start + d.width / 2,
      );
      suggest(
        [(x * p.w) / rival.w, (y * p.h) / rival.h],
        (d.width * p.w) / rival.w,
        "Missing door",
      );
    }
  for (const w of p.walls)
    for (const end of ["a", "b"] as const) {
      const hit = nearest(p, w[end], w.id);
      if (
        hit &&
        issues.some(
          (i) =>
            i.target &&
            length(i.target, w[end]) < 1e-7 &&
            length(i.point, hit.point) < 1e-7,
        )
      )
        continue;
      if (!hit || hit.gap > unit * 0.001)
        issues.push({
          kind: "Loose end",
          point: w[end],
          target: hit && hit.gap < unit * 0.028 ? hit.point : undefined,
          ...(hit &&
          hit.gap < 2 * Math.min(p.w / pixels.width, p.h / pixels.height) - 1e-7
            ? { tinyGap: true }
            : {}),
          id: w.id,
          end,
        });
    }
  for (const r of p.rooms) {
    let weakest = 1,
      point = r.polygon[0];
    r.polygon.forEach((a, j) => {
      const b = r.polygon[(j + 1) % r.polygon.length];
      let support = 0;
      for (let i = 0; i < 12; i++) {
        const t = (i + 0.5) / 12;
        const q: P = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const k =
          4 *
          (Math.min(
            pixels.height - 1,
            Math.floor((q[1] * pixels.height) / p.h),
          ) *
            pixels.width +
            Math.min(
              pixels.width - 1,
              Math.floor((q[0] * pixels.width) / p.w),
            ));
        if (
          (nearest(p, q)?.gap ?? Infinity) < unit * 0.009 ||
          pixels.data[k] + pixels.data[k + 1] + pixels.data[k + 2] < 410
        )
          support++;
      }
      if (support / 12 < weakest) {
        weakest = support / 12;
        point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
    });
    if (weakest < 0.75) issues.push({ kind: "Room edge", id: r.id, point });
  }
  return issues;
}
