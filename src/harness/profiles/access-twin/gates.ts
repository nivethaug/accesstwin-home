import { world, doorCenter, type Chair, type Pose } from "../../../navigation";
import { widen, audit } from "../../../access";
import type { Plan } from "../../../model";
import { pause, reject } from "../../core/recovery";
import { geometryError } from "./geometry";
import type { Data, Profile, Navigation } from "./policies";
const same = (a: Pose, b: Pose) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.a - b.a) < 1e-6;
export function simulationError(plan: Plan, chair: Chair, nav: Navigation) {
  const field = world(plan, chair);
  if (!nav.start || nav.reason || !field.fits(nav.start))
    return nav.reason || "Check the entrance and starting clearance.";
  const door = plan.doors.find((d) => d.id === plan.entrance);
  if (!door || door.width < chair.width) return "Check entrance width.";
  const wall = plan.walls.find((w) => w.id === door.wall)!;
  const [x, y] = doorCenter(plan, door),
    { a } = nav.start;
  const nx = Math.cos(a),
    ny = Math.sin(a);
  const distance = (nav.start.x - x) * nx + (nav.start.y - y) * ny;
  if (
    Math.abs((wall.b[0] - wall.a[0]) * nx + (wall.b[1] - wall.a[1]) * ny) >
      1e-6 ||
    Math.abs((nav.start.x - x) * ny - (nav.start.y - y) * nx) > 1e-6 ||
    distance < chair.length / 2 - 1e-6 ||
    distance > chair.length / 2 + 0.16
  )
    return "Start is detached from the entrance.";
  if (!nav.routes.size)
    return "No destination reached. Check the traced rooms and openings.";
  for (const [id, path] of nav.routes) {
    const room = plan.rooms.find((r) => r.id === id);
    if (!room || !path.length || !same(path[0], nav.start))
      return "Route does not start at the entrance.";
    let prev = nav.start;
    for (const q of path) {
      if (
        !Number.isFinite(q.a) ||
        Math.abs(q.a - prev.a) > Math.PI + 0.001 ||
        !field.fits(q)
      )
        return "Invalid route position.";
      const travel =
        (q.x - prev.x) * Math.cos(prev.a) + (q.y - prev.y) * Math.sin(prev.a);
      if (
        (Math.abs(q.a - prev.a) > 1e-6 && Math.abs(travel) > 1e-6) ||
        !same(field.move(prev, travel, q.a - prev.a), q)
      )
        return "Route crosses a barrier.";
      prev = q;
    }
    if (!world({ ...plan, boundary: room.polygon }, chair).fits(prev))
      return "Chair does not fit inside " + room.name + ".";
  }
}
export function verificationError(data: Readonly<Data>) {
  const {
    plan,
    original,
    fix,
    proposal,
    nav,
    findings,
    chair,
    limits,
    fixture,
  } = data;
  if (JSON.stringify(plan) !== original) return "Original geometry changed.";
  if (!findings || !nav) return "Analysis missing.";
  if (!fix) return;
  if (!proposal) return "Proposal missing.";
  const error = geometryError(proposal.plan);
  if (error) return error;
  if (
    JSON.stringify(widen(plan, fix.door, fix.width)) !==
    JSON.stringify(proposal.plan)
  )
    return "Unexpected changes outside the proposed opening.";
  if (
    JSON.stringify(audit(proposal.plan, limits, fixture)) !==
    JSON.stringify(proposal.findings)
  )
    return "Recalculate proposed clearances.";
  const invalid = simulationError(proposal.plan, chair, proposal.nav);
  if (invalid) return invalid;
  if ([...nav.routes.keys()].some((id) => !proposal.nav.routes.has(id)))
    return "Proposal loses an existing route.";
  const gained = [...proposal.nav.routes.keys()].filter(
    (id) => !nav.routes.has(id),
  );
  if (!gained.length) return "No new route. Try another opening or width.";
  if (JSON.stringify(gained) !== JSON.stringify(proposal.gained))
    return "Route comparison changed.";
}
export const gates: Profile["gates"] = {
  extraction: ({ extractionError }, ctx) =>
    extractionError
      ? ctx.attempt < 2 && !ctx.answer
        ? { action: "retry", message: extractionError }
        : pause(extractionError)
      : undefined,
  geometry: ({ plan }) => {
    const error = geometryError(plan);
    return error ? reject(error) : undefined;
  },
  correction: ({ plan, fixture }) => {
    const error = geometryError(plan);
    if (error) return pause(error);
    if (!plan.walls.length)
      return pause("Set scale and trace walls, or use the local detector.");
    if (!fixture && !plan.boundary)
      return pause("Trace the building outline in 2D.");
    if (!plan.entrance) return pause("Add an opening and select the entrance.");
    if (!plan.rooms.length) return pause("Mark a destination room in 2D.");
  },
  measurements: ({ plan, fixture, confirmed, chair, limits }) => {
    if (
      !Object.values({ ...limits, ...chair }).every(
        (n) => Number.isFinite(n) && n > 0,
      )
    )
      return reject("Check chair dimensions and clearance limits.");
    if (
      plan.scale !== "user-confirmed" &&
      !(fixture && plan.scale === "calculated")
    )
      return pause("Calibrate a known distance in 2D.");
    if (plan.rooms.some((r) => r.measuredWidth === 0 || r.measuredTurn === 0))
      return reject("Check recorded measurements.");
    const missing = plan.doors.filter(
      (d) =>
        d.source !== "user-confirmed" &&
        !(fixture && plan.scale === "calculated" && d.source === "calculated"),
    );
    if (!confirmed && (!fixture || missing.length))
      return pause(
        "Review scale and openings. " +
          (missing.length ? missing.length + " unverified. " : "") +
          "Estimates stay unverified.",
      );
  },
  simulation: ({ plan, chair, nav, fix }) => {
    // A narrow entrance is a blocked baseline, never a successful simulation.
    // Only an explicit request to widen that entrance may proceed to re-verification.
    if (
      fix &&
      fix.door === plan.entrance &&
      !nav?.start &&
      nav?.routes.size === 0 &&
      plan.doors.some((d) => d.id === fix.door && d.width < chair.width)
    )
      return;

    const error = simulationError(plan, chair, nav!);
    return error ? reject(error) : undefined;
  },
  verification: (data) => {
    const error = verificationError(data);
    return error ? reject(error) : undefined;
  },
};
