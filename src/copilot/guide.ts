import { audit, mm, defaultProposalWidth, type Limits } from "../access";
import {
  edges,
  distance,
  doorCenter,
  blocked,
  routeMap,
  type Chair,
} from "../navigation";
import { type Plan, type P, doorWidth, appendWall, at } from "../model";
import { insertDoor, type Issue } from "../vision/adaptive";
import { createRun } from "../harness/core/orchestrator";
import { pause, reject } from "../harness/core/recovery";
import type { Workflow } from "../harness/core/types";
import { geometryError } from "../harness/profiles/access-twin/geometry";
import {
  simulationError,
  verificationError,
} from "../harness/profiles/access-twin/gates";
import { accessRun } from "../harness/profiles/access-twin/workflow";
import type { Data } from "../harness/profiles/access-twin/policies";
import type { Comparison } from "../Assessment";

export type View = {
  room: string;
  status: string;
  scenario: string;
  plan: Plan;
  comparison?: Comparison;
  select: (id: string) => void;
  report: () => void;
};
export type Project = {
  plan: Plan;
  fixture: boolean;
  chair: Chair;
  limits: Limits;
  door: string;
  room: string;
  previous?: Plan;
  confirmed: boolean;
  issues: Issue[];
  source?: string;
  scenario: string;
  status: string;
};
export type Intent =
  | "get_current_project"
  | "get_correction_suggestions"
  | "highlight_element"
  | "select_room"
  | "add_wall"
  | "add_door"
  | "update_door_width"
  | "confirm_measurement"
  | "set_wheelchair_dimensions"
  | "run_simulation"
  | "check_accessibility"
  | "preview_autofix"
  | "apply_autofix"
  | "undo_change"
  | "generate_assessment";
export type Command = {
  tool: Intent;
  room?: string;
  door?: string;
  wall?: string;
  width?: number;
  length?: number;
  points?: P[];
  offset?: number;
  reviewIndex?: number;
  topic?: "import" | "scale" | "greeting";
};
type Reply = {
  text: string;
  room?: string;
  door?: string;
  wall?: string;
  point?: P;
  plan?: Plan;
  chair?: Chair;
  fix?: Readonly<Data>;
  report?: {
    routes: ReturnType<typeof routeMap>;
    findings: ReturnType<typeof audit>;
  };
  form?: "measure" | "width" | "chair" | "wall" | "door";
  simulate?: boolean;
};
type State = { reply?: Reply };
type Flow = Workflow<
  State,
  Intent | "validate" | "authorize",
  "input" | "verify" | "approval",
  "approve"
>;
const measured = (p: Plan) =>
  p.scale === "user-confirmed" || p.scale === "calculated";
function adjacent(p: Plan, id: string) {
  const room = p.rooms.find((r) => r.id === id);
  return room
    ? p.doors
        .filter((d) => {
          const [x, y] = doorCenter(p, d);
          return edges(room.polygon).some((edge) => distance(edge, x, y) < 0.1);
        })
        .sort((a, b) => a.width - b.width)
    : [];
}
export function stage(c: Project) {
  const p = c.plan;
  if (!p.walls.length) return "Import & extract";
  if (!measured(p)) return "Calibrate scale";
  if (!c.fixture && !p.boundary) return "Trace outline";
  if (!p.entrance) return "Choose entrance";
  if (!p.rooms.length) return "Identify rooms";
  if (
    p.doors.some(
      (d) =>
        d.source !== "user-confirmed" &&
        !(c.fixture && d.source === "calculated"),
    )
  )
    return "Confirm measurements";
  return c.status === "Editing" ? "Check access" : "Simulation";
}
export function interpretLocal(
  text: string,
  c: Project,
  model?: string,
): Command {
  const t = text.toLowerCase().trim(),
    p = c.plan;
  if (
    /^(hi|hello|hey|hiya|good (morning|afternoon|evening))(\s+(there|copilot|access\s*twin))?[!.?\s]*$/.test(
      t,
    )
  )
    return { tool: "get_current_project", topic: "greeting" };
  const named = [...p.rooms]
    .sort((a, b) => b.name.length - a.name.length)
    .find((r) => t.includes(r.name.toLowerCase()));
  const explicit = t.match(/\bd\d+\b/i)?.[0];
  const room = named?.id ?? (explicit ? undefined : c.room || undefined);
  const door = explicit
    ? (p.doors.find((d) => d.id.toLowerCase() === explicit)?.id ?? explicit)
    : named
      ? adjacent(p, named.id)[0]?.id
      : c.door || adjacent(p, room ?? "")[0]?.id;
  const wall = p.walls.find((w) =>
    t.split(/\s+/).includes(w.id.toLowerCase()),
  )?.id;
  const cmd = (tool: Intent): Command => ({ tool, door, room, wall });
  const width = t.match(/(?:^|\s)(\d{2,4})\s*mm\b/)?.[1];
  if (/\b(import|upload)\b/.test(t))
    return { tool: "get_correction_suggestions", topic: "import" };
  if (/calibrat|set scale/.test(t))
    return { tool: "get_correction_suggestions", topic: "scale" };
  if (/\bundo\b/.test(t)) return cmd("undo_change");
  if (/\b(report|assessment|print|pdf)\b/.test(t))
    return cmd("generate_assessment");
  if (/auto\s*fix|widen|make .*accessible|fix .*door/.test(t))
    return {
      ...cmd("preview_autofix"),
      width: width ? Number(width) / 1000 : undefined,
    };
  if (/(add|draw|insert|place) (a |an |missing )?wall/.test(t))
    return cmd("add_wall");
  if (/(add|insert|place) (a |an |missing )?(door|opening)/.test(t))
    return cmd("add_door");
  if (/chair/.test(t) && /size|dimension|set|change/.test(t)) {
    const pair = t.match(/(\d{3,4})\s*(?:mm)?\s*[x×]\s*(\d{3,4})\s*mm\b/);
    return {
      ...cmd("set_wheelchair_dimensions"),
      width: pair ? Number(pair[1]) / 1000 : undefined,
      length: pair ? Number(pair[2]) / 1000 : undefined,
    };
  }
  if (/measure|confirm/.test(t)) return cmd("confirm_measurement");
  if (/\b(set|change|update|edit)\b/.test(t) && /width|door|mm/.test(t))
    return {
      ...cmd("update_door_width"),
      width: width ? Number(width) / 1000 : undefined,
    };
  if (/why|inaccessible|blocked|accessib|barrier|check|clearance/.test(t))
    return cmd("check_accessibility");
  if (/reach|simulate|simulation|navigate|route|drive/.test(t))
    return cmd("run_simulation");
  if (/next|correct|suggest|review|help|import|scale|calibrat|missing/.test(t))
    return cmd("get_correction_suggestions");
  if (/show|highlight|select|locate/.test(t) || named || explicit)
    return cmd(named && !explicit ? "select_room" : "highlight_element");
  const safe = [
    "get_current_project",
    "get_correction_suggestions",
    "highlight_element",
    "select_room",
    "run_simulation",
    "check_accessibility",
    "preview_autofix",
    "generate_assessment",
  ] as const;
  return cmd(safe.find((k) => k === model) ?? "get_current_project");
}
function guidance(c: Project, reviewIndex?: number): Reply {
  const p = c.plan;
  if (!p.walls.length)
    return {
      text: "Import a PNG, JPEG or PDF, then open Correction studio and compare Local detector with the source. Start with the entrance wall.",
    };
  if (reviewIndex !== undefined && c.issues.length) {
    const priority = {
      "Missing door": 0,
      "Window?": 1,
      "Loose end": 2,
      "Room edge": 3,
    };
    const list = [...c.issues].sort(
      (a, b) => priority[a.kind] - priority[b.kind],
    );
    const index = reviewIndex % list.length;
    const issue = list[index];
    return {
      point: issue.point,
      door: issue.doorId,
      wall: issue.kind === "Room edge" ? undefined : issue.id,
      room: issue.kind === "Room edge" ? issue.id : undefined,
      text:
        "Review " +
        (index + 1) +
        " of " +
        list.length +
        " · " +
        (issue.kind === "Missing door"
          ? "Check the marked gap. If it is a doorway, place it in Correction studio."
          : issue.kind === "Window?"
            ? "Window or door? Compare the highlighted opening with the source. Windows cannot serve as a route."
            : issue.kind === "Loose end"
              ? "Check the marked wall end before snapping. An unintended gap may create a false route."
              : "Check the marked room boundary against the source."),
    };
  }
  if (!measured(p))
    return {
      text: "Choose Calibrate scale in 2D. Mark the ends of a known length and enter the actual distance in metres. Do not estimate from the image.",
    };
  if (!c.fixture && !p.boundary)
    return {
      text: "Trace the exterior outline in 2D. Follow the outside corners and finish the outline before checking routes.",
    };
  if (!p.entrance)
    return {
      text: "Choose the exterior entrance door in 2D. Add the opening first if it is missing.",
    };
  if (c.issues.length) return guidance(c, 0);
  if (!p.rooms.length)
    return {
      text: "Mark a room in 2D or trace its polygon in Correction studio. Name the destination before simulating.",
    };
  const f = audit(p, c.limits, c.fixture)
    .filter((f) => f.kind === "door")
    .sort((a, b) => (a.value ?? 0) - (b.value ?? 0))
    .find((f) => f.status !== "PASS");
  if (f)
    return {
      door: f.id,
      form: f.status === "MEASURE" ? "measure" : undefined,
      text:
        f.status === "MEASURE"
          ? "Measure the usable clear opening of " +
            f.id +
            " with the door fully open."
          : f.id +
            " falls below the door target. Check the route before previewing a wider opening.",
    };
  return {
    text: "Run the wheelchair simulation, then review any MEASURE items in Checks before generating your assessment.",
  };
}
export function guideRun(c: Project, command: Command) {
  const { plan: p, chair, fixture, limits } = c;
  const { room, door, wall, width } = command;
  const d = p.doors.find((d) => d.id === door);
  const r = p.rooms.find((r) => r.id === room);
  const focus = (): Reply => {
    if (wall) return { wall, text: "Highlighted wall " + wall + " in 2D." };
    if (!r && !d)
      return { text: "Choose a room or door from this plan first." };
    return {
      room: r?.id,
      door: d?.id,
      text: "Selected " + (r?.name ?? door) + ".",
    };
  };
  function edit(confirm: boolean): Reply {
    if (!d) throw Error("Select an existing doorway first.");
    if (!measured(p)) throw Error("Calibrate the scale first.");
    if (width === undefined)
      return {
        door,
        form: confirm ? "measure" : "width",
        text: confirm
          ? "Enter the actual clear width of " + door + " in millimetres."
          : "Enter a proposed opening width in millimetres.",
      };
    return {
      door,
      text:
        door +
        " · " +
        mm(d.width) +
        " → " +
        mm(width) +
        " mm. " +
        (confirm
          ? "Confirm only if you measured this opening."
          : "This replaces the current width with an estimate."),
      plan: doorWidth(p, d.id, width, confirm),
    };
  }
  function results(mode: "simulation" | "checks" | "report"): Reply {
    const routes = routeMap(p, chair, !fixture),
      findings = audit(p, limits, fixture);
    const issue = routes.routes.size
      ? simulationError(p, chair, routes)
      : undefined;
    if (issue) throw Error(issue);
    if (mode === "report")
      return {
        text: "Opened the assessment. MEASURE items need confirmation.",
        report: { routes, findings },
      };
    const source = fixture
      ? "Sample plan. "
      : findings.some((f) => f.source === "Estimate" || f.source === "Unknown")
        ? "Draft geometry. "
        : "Modeled routes. ";
    const summary =
      routes.reason ||
      (!p.rooms.length
        ? "Mark a room first."
        : p.rooms
            .map(
              (x) =>
                x.name +
                " · " +
                (routes.routes.has(x.id) ? "Route found" : "No route found"),
            )
            .join("\n"));
    if (mode === "simulation")
      return {
        room,
        simulate: true,
        text:
          source +
          mm(chair.width) +
          " × " +
          mm(chair.length) +
          " mm wheelchair.\n" +
          summary +
          "\nPhysical clearance still requires on-site verification.",
      };
    const f = findings.find((f) => f.kind === "door" && f.id === door);
    const reason =
      routes.reason ||
      (r
        ? routes.routes.has(r.id)
          ? "A modeled route reaches " + r.name + "."
          : blocked(p, r.id, chair)
        : "");
    return {
      door,
      room,
      text:
        source +
        reason +
        "\n" +
        (f
          ? f.id +
            " · " +
            f.source +
            " · " +
            (f.value === undefined ? "width unknown" : mm(f.value) + " mm") +
            " / " +
            mm(f.limit) +
            " mm target · " +
            f.status +
            "\n"
          : "") +
        ["FAIL", "MEASURE", "PASS"]
          .map((s) => findings.filter((f) => f.status === s).length + " " + s)
          .join(" · ") +
        ". Route feasibility and guideline checks are separate.",
    };
  }
  async function fix(signal: AbortSignal): Promise<Reply> {
    if (!d) throw Error("Select a doorway adjacent to the destination first.");
    const target =
      width ?? Math.max(defaultProposalWidth, chair.width, limits.door);
    const run = accessRun({
      plan: p,
      fixture,
      chair,
      limits,
      confirmed: c.confirmed,
      fix: { door: d.id, width: target },
    });
    const stop = () => run.cancel();
    signal.addEventListener("abort", stop, { once: true });
    try {
      const state = await run.start(),
        data = state.data;
      if (state.status !== "complete" || !data.proposal || !data.nav)
        throw Error(
          state.message +
            " Review the plan in Checks before applying a change.",
        );
      if (r && !data.proposal.nav.routes.has(r.id))
        throw Error(
          "The proposal does not reach " + r.name + ". Check other barriers.",
        );
      return {
        door,
        room,
        fix: data,
        plan: data.proposal.plan,
        text:
          "AutoFix · " +
          d.id +
          " · " +
          mm(d.width) +
          " → " +
          mm(target) +
          " mm (proposed).\nReachable rooms " +
          data.nav.routes.size +
          " → " +
          data.proposal.nav.routes.size +
          ". New routes to " +
          p.rooms
            .filter((r) => data.proposal!.gained.includes(r.id))
            .map((r) => r.name)
            .join(", ") +
          ". Structural feasibility is unverified.",
      };
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }
  const tools: Flow["tools"] = {
    validate: () => ({}),
    authorize: () => ({}),
    get_current_project: () => ({
      reply: {
        text:
          (command.topic === "greeting"
            ? "Hi! Welcome to AccessTwin Home. I'm here to help you explore your plan and check wheelchair accessibility.\n\nHere's your current project.\n"
            : "") +
          p.name +
          " · " +
          c.scenario +
          " · " +
          c.status +
          "\n" +
          p.walls.length +
          " walls, " +
          p.doors.length +
          " doors, " +
          p.rooms.length +
          " rooms. Scale " +
          p.scale +
          ". " +
          stage(c) +
          ". Ask what to do next.",
      },
    }),
    get_correction_suggestions: () => ({
      reply:
        command.topic === "import"
          ? {
              text: "Choose Import plan in the header and select a PNG, JPEG or PDF. Open Correction studio and compare Local detector with the source before applying the draft.",
            }
          : command.topic === "scale"
            ? {
                text: "In 2D, choose Calibrate scale and mark the endpoints of a known distance. Enter the real length in metres, then recheck all widths.",
              }
            : guidance(c, command.reviewIndex),
    }),
    select_room: () => ({ reply: focus() }),
    highlight_element: () => ({ reply: focus() }),
    update_door_width: () => ({ reply: edit(false) }),
    confirm_measurement: () => ({ reply: edit(true) }),
    add_wall: () => {
      const [a, b] = command.points ?? [];
      if (!a || !b)
        return {
          reply: {
            text: "Enter two wall endpoints in plan metres from the top left. You can also trace visually in 2D.",
            form: "wall",
          },
        };
      return {
        reply: {
          plan: appendWall(p, a, b),
          text:
            "Add a wall from " + a.join(", ") + " to " + b.join(", ") + " m.",
        },
      };
    },
    add_door: () => {
      const w = p.walls.find((w) => w.id === wall);
      if (!w || width === undefined || command.offset === undefined)
        return {
          reply: {
            form: "door",
            text: "Choose the wall and enter the centre distance from its first endpoint and the opening width.",
          },
        };
      const t = command.offset;
      const q = at(w, t);
      const next = insertDoor(p, q, width, w.id),
        placed = next.doors.at(-1)!;
      if (
        Math.abs(placed.width - width) > 1e-7 ||
        Math.abs(placed.start + width / 2 - t) > 1e-7
      )
        throw Error(
          "The opening would shift or overlap. Choose another position.",
        );
      return {
        reply: {
          plan: next,
          text:
            "Add an estimated " +
            mm(width) +
            " mm door on " +
            wall +
            ", centred " +
            mm(t) +
            " mm from the start.",
        },
      };
    },
    set_wheelchair_dimensions: () => ({
      reply:
        width === undefined || command.length === undefined
          ? {
              form: "chair",
              text: "Enter the wheelchair’s full width and length in millimetres.",
            }
          : {
              chair: { width, length: command.length },
              text:
                "Set wheelchair to " +
                mm(width) +
                " × " +
                mm(command.length) +
                " mm.",
            },
    }),
    run_simulation: () => ({ reply: results("simulation") }),
    check_accessibility: () => ({ reply: results("checks") }),
    generate_assessment: () => ({ reply: results("report") }),
    preview_autofix: async (_, { signal }) => ({ reply: await fix(signal) }),
    apply_autofix: ({ reply }) => {
      if (!reply?.fix) throw Error("Preview a verified AutoFix first.");
      return {};
    },
    undo_change: () => {
      if (!c.previous) throw Error("No earlier edit to restore.");
      return {
        reply: {
          plan: c.previous,
          text: "Restore the previous plan and its measurements?",
        },
      };
    },
  };
  const workflow: Flow = {
    tools,
    budget: { maxActiveMs: 12000, maxAttempts: 6, maxRetries: 0 },
    steps: [
      { tool: "validate", gates: ["input"] },
      { tool: command.tool, gates: ["verify"] },
      { tool: "authorize", gates: ["approval"] },
      ...(command.tool === "preview_autofix"
        ? [{ tool: "apply_autofix" as const, gates: ["verify" as const] }]
        : []),
    ],
    gates: {
      input: () => {
        const err = geometryError(p);
        if (err) return reject(err);
        if (door && !d) return reject("That doorway is not on this plan.");
        if (room && !r) return reject("That room is not on this plan.");
        if (wall && !p.walls.some((w) => w.id === wall))
          return reject("Choose an existing wall.");
        if (width !== undefined && (!Number.isFinite(width) || width <= 0))
          return reject("Enter a positive width.");
        if (
          (command.tool === "add_door" || command.tool === "add_wall") &&
          !measured(p)
        )
          return reject("Calibrate the plan first or trace in the 2D editor.");
      },
      verify: ({ reply }) => {
        if (!reply) return reject("Tool did not return a result.");
        if (reply.plan) {
          const error = geometryError(reply.plan);
          if (error) return reject(error);
        }
        if (
          reply.chair &&
          !(
            reply.chair.width >= 0.3 &&
            reply.chair.width <= 1.5 &&
            reply.chair.length >= 0.3 &&
            reply.chair.length <= 2.2
          )
        )
          return reject("Use width 300–1500 mm and length 300–2200 mm.");
        if (reply.fix) {
          const error = verificationError(reply.fix);
          if (error) return reject(error);
        }
      },
      approval: ({ reply }, { answer }) =>
        (reply?.plan || reply?.chair) && answer !== "approve"
          ? pause("Review this change before applying.")
          : undefined,
    },
  };
  return createRun(workflow, {});
}
