import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  useRef,
  type MouseEvent,
} from "react";
import {
  DoorOpen,
  PenLine,
  MousePointer2,
  Undo2,
  Redo2,
  Box,
  Hexagon,
  Ruler,
  Check,
  X,
  Trash2,
  Plus,
  Minus,
} from "lucide-react";
import { at, length, pieces, scalePlan, type Plan, type P } from "./model";
import { geometryError } from "./harness/profiles/access-twin/geometry";
import {
  compare,
  insertDoor,
  moveEnd,
  nearest,
  priorityIssues,
  review,
  snap,
  type Candidate,
  type Issue,
} from "./vision/adaptive";
import { enclosedRooms } from "./vision/enclosed";
import "./studio.css";
import type { RemoteSession } from "./vision/remote";
const Twin = lazy(() => import("./Twin"));
type Comparison = Awaited<ReturnType<typeof compare>>;
type Props = {
  base: Plan;
  image: string;
  unet: boolean | RemoteSession;
  close: () => void;
  apply: (
    p: Plan,
    seconds: number,
    edits: number,
    choice: string,
    reviewDraft: (current: Plan) => Issue[],
  ) => void;
  trial?: string;
};
const tools = [
  ["Select", "V", MousePointer2],
  ["Wall", "W", PenLine],
  ["Door", "D", DoorOpen],
  ["Room", "R", Hexagon],
  ["Scale", "S", Ruler],
] as const;
type Tool = (typeof tools)[number][0];
const colors = {
  "Loose end": "#d33d30",
  "Missing door": "#c77005",
  "Window?": "#1659c1",
  "Room edge": "#8244bd",
};
type Selection = {
  type: "wall" | "door" | "room";
  id: string;
  vertex?: number;
  end?: "a" | "b";
};

export default function Studio(props: Props) {
  const { base, image, unet, close } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [data, load] = useState<Comparison>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
    const ctrl = new AbortController();
    void compare(base, image, unet, ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) load(result);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, [base, image, unet]);
  return (
    <dialog
      className="studio"
      aria-label="Correction studio"
      ref={ref}
      onCancel={(e) => e.preventDefault()}
    >
      {data ? (
        <Editor {...props} data={data} />
      ) : (
        <div className="studioWait">
          <strong>
            {failed
              ? "Could not read the source plan"
              : "Checking plan geometry…"}
          </strong>
          <p>
            {typeof unet === "object"
              ? "Local detector and private AWS CPU U-Net · Sending resized PNG over HTTPS"
              : (unet ? "Local detector and CPU U-Net" : "Local detector") +
                " · Your image stays on this device"}
          </p>
          <button onClick={close}>Cancel</button>
        </div>
      )}
    </dialog>
  );
}

function Editor({
  base,
  image,
  close,
  apply,
  data,
  trial,
}: Props & { data: Comparison }) {
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    editor.current?.focus();
  }, []);
  const options = data.choices;
  const initial =
    options.find((c) => c.label === "Current plan" && c.plan) ?? data.best;
  const [choice, pick] = useState(initial);
  const [past, setPast] = useState([initial?.plan ?? base]),
    [future, setFuture] = useState<Plan[]>([]);
  const [selection, select] = useState<Selection>(),
    [points, trace] = useState<P[]>([]);
  const [tool, mode] = useState<Tool>("Select"),
    [error, warn] = useState(""),
    [live, preview] = useState(false);
  const [zoom, resize] = useState(1),
    [active, focus] = useState<Issue>(),
    [edits, count] = useState(0);
  const [started] = useState(() => performance.now());
  const [markers, show] = useState(true);
  const p = past[past.length - 1],
    unit = Math.max(p.w, p.h);
  const [expanded, expand] = useState(false);
  const allIssues = useMemo(
    () =>
      review(
        p,
        data.hints,
        options.flatMap((c) => (c !== choice && c.plan ? [c.plan] : [])),
        data.pixels,
      ),
    [p, data, options, choice],
  );
  const priority = priorityIssues(allIssues);
  const issues = expanded ? allIssues : priority;
  const room = p.rooms.find((r) => r.id === selection?.id);
  const door = p.doors.find((d) => d.id === selection?.id);
  const wall = p.walls.find((w) => w.id === selection?.id);
  const u = unit / 150;
  function reset(next: Tool = "Select") {
    mode(next);
    select(undefined);
    trace([]);
    focus(undefined);
    warn("");
  }
  function commit(build: () => Plan) {
    try {
      const next = build();
      const issue = geometryError(next);
      if (issue) throw Error(issue);
      setPast([...past.slice(-99), next]);
      setFuture([]);
      count((n) => n + 1);
      reset();
      return true;
    } catch (e) {
      warn(e instanceof Error ? e.message : "Check the geometry.");
      return false;
    }
  }
  function switchTo(c: Candidate) {
    if (c === choice || !c.plan) return;
    if (
      (past.length > 1 || points.length) &&
      !confirm("Replace your in-progress corrections with this candidate?")
    )
      return;
    pick(c);
    setPast([c.plan]);
    setFuture([]);
    reset();
  }
  function undo() {
    if (points.length) {
      trace(points.slice(0, -1));
      return;
    }
    if (past.length > 1) {
      setPast(past.slice(0, -1));
      setFuture([p, ...future]);
      reset();
    }
  }
  function redo() {
    if (future.length) {
      setPast([...past, future[0]]);
      setFuture(future.slice(1));
      reset();
    }
  }
  function remove() {
    if (door)
      commit(() => ({
        ...p,
        entrance: p.entrance === door.id ? undefined : p.entrance,
        doors: p.doors.filter((t) => t !== door),
      }));
    if (room)
      commit(() => ({ ...p, rooms: p.rooms.filter((r) => r !== room) }));
    if (wall) {
      const doors = p.doors.filter((d) => d.wall !== wall.id);
      if (
        doors.length !== p.doors.length &&
        !confirm("Also remove the openings on this wall?")
      )
        return;
      commit(() => ({
        ...p,
        walls: p.walls.filter((w) => w !== wall),
        doors,
        entrance: doors.some((d) => d.id === p.entrance)
          ? p.entrance
          : undefined,
      }));
    }
  }
  function finishRoom() {
    if (points.length < 3) return;
    commit(() => ({
      ...p,
      rooms: [
        ...p.rooms,
        {
          id: crypto.randomUUID(),
          polygon: points,
          name: "Room " + (p.rooms.length + 1),
        },
      ],
    }));
  }
  function polygon(poly: P[]) {
    if (!room) return;
    commit(() => ({
      ...p,
      rooms: p.rooms.map((r) =>
        r === room
          ? {
              ...r,
              polygon: poly,
              measuredTurn: undefined,
              measuredWidth: undefined,
            }
          : r,
      ),
    }));
  }
  function addDoor(q: P, width?: number, id?: string) {
    const next = () => insertDoor(p, q, width, id);
    if (commit(next)) mode("Door");
  }
  function canvas(e: MouseEvent<SVGSVGElement>) {
    const cursor = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    const q: P = [cursor.x, cursor.y];
    if (q[0] < 0 || q[1] < 0 || q[0] > p.w || q[1] > p.h) return;
    const t = e.target as SVGElement;
    if (tool === "Door") {
      addDoor(q);
      return;
    }
    if (tool === "Scale") {
      if (!points.length) {
        trace([q]);
        return;
      }
      const m = Number(
        prompt("Known physical distance between the two points in metres"),
      );
      if (m > 0 && length(points[0], q) > 0.001)
        commit(() => scalePlan(p, m / length(points[0], q)));
      else reset();
      return;
    }
    if (tool === "Wall" || tool === "Room") {
      const v = e.shiftKey ? q : snap(p, q);
      if (
        tool === "Room" &&
        points.length >= 3 &&
        length(v, points[0]) < u * 2
      ) {
        finishRoom();
        return;
      }
      if (tool === "Wall" && points.length) {
        if (
          commit(() => ({
            ...p,
            walls: [
              ...p.walls,
              { id: crypto.randomUUID(), a: points[0], b: v },
            ],
          }))
        )
          mode("Wall");
      } else trace([...points, v]);
      return;
    }
    if (selection?.vertex !== undefined && room) {
      const poly = room.polygon.slice();
      poly[selection.vertex] = e.shiftKey ? q : snap(p, q);
      polygon(poly);
      return;
    }
    if (selection?.end && wall) {
      const end = selection.end;
      commit(() =>
        moveEnd(p, wall.id, end, e.shiftKey ? q : snap(p, q, wall.id)),
      );
      return;
    }
    warn("");
    focus(undefined);
    if (t.dataset.door) select({ type: "door", id: t.dataset.door });
    else if (t.dataset.room) select({ type: "room", id: t.dataset.room });
    else {
      const hit = nearest(p, q);
      select(
        hit && hit.gap < unit * 0.015
          ? { type: "wall", id: hit.wall.id }
          : undefined,
      );
    }
  }
  function chooseIssue(i: Issue) {
    reset();
    focus(i);
    show(true);
    if (i.kind === "Room edge" && i.id) select({ type: "room", id: i.id });
  }
  function closeSafe() {
    if (!edits || confirm("Discard studio changes?")) close();
  }
  const hint =
    tool === "Wall"
      ? "Click two ends · Shift bypasses snapping"
      : tool === "Door"
        ? "Click a wall to place an estimated opening"
        : tool === "Scale"
          ? "Click two points a known distance apart"
          : tool === "Room"
            ? "Click corners · Enter to close polygon"
            : selection?.vertex !== undefined || selection?.end
              ? "Click the new position · Esc cancels"
              : "Select a door, wall, room or numbered marker";
  return (
    <div
      className="studioBody"
      tabIndex={-1}
      ref={editor}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        const k = e.key.toLowerCase();
        if ((e.metaKey || e.ctrlKey) && ["z", "y"].includes(k)) {
          e.preventDefault();
          if (k === "y" || e.shiftKey) redo();
          else undo();
          return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (k === "escape") {
          reset();
          return;
        }
        if (k === "enter" && tool === "Room" && points.length >= 3) {
          e.preventDefault();
          finishRoom();
          return;
        }
        if (k === "delete") {
          remove();
          return;
        }
        const target = tools.find((t) => t[1].toLowerCase() === k);
        if (target) reset(target[0]);
      }}
    >
      <div className="studioRow studioHead">
        <div>
          <strong>Correction studio</strong>
          <span>{trial ?? base.name}</span>
        </div>
        <button onClick={closeSafe} aria-label="Close studio">
          <X />
        </button>
        <button
          className="primary"
          disabled={!p.walls.length || !!points.length || !!geometryError(p)}
          onClick={() =>
            apply(
              p,
              (performance.now() - started) / 1000,
              edits,
              choice?.label ?? "Manual",
              (current) =>
                priorityIssues(
                  review(
                    current,
                    data.hints,
                    options.flatMap((c) =>
                      c !== choice && c.plan ? [c.plan] : [],
                    ),
                    data.pixels,
                  ),
                ),
            )
          }
        >
          <Check />
          {trial ? "Finish plan" : "Apply corrections"}
        </button>
      </div>
      <div className="studioRow candidates">
        {options.map((c) => (
          <button
            key={c.label}
            aria-label={c.label}
            title={c.reason}
            disabled={!c.plan}
            aria-pressed={choice === c}
            onClick={() => switchTo(c)}
          >
            {c.label}{" "}
            <span>
              {c.plan ? Math.round(c.score * 100) + " / 100" : "Unavailable"}
            </span>
            {c === data.best && <b>Recommended</b>}
          </button>
        ))}
        <span>
          {options.some((c) => c.label === "Cloud U-Net" && !c.plan)
            ? "Cloud unavailable. Continue locally or reopen cloud import to retry."
            : "Source alignment · Recommendation considers wall fit and review effort"}
        </span>
      </div>
      <div className="studioRow studioTools">
        {tools.map(([name, key, Icon]) => (
          <button
            key={name}
            title={name + " (" + key + ")"}
            aria-pressed={tool === name}
            onClick={() => reset(name)}
          >
            <Icon />
            {name}
            <kbd>{key}</kbd>
          </button>
        ))}
        <button
          aria-label="Undo"
          title="Undo (Ctrl Z)"
          disabled={past.length === 1 && !points.length}
          onClick={undo}
        >
          <Undo2 />
        </button>
        <button
          aria-label="Redo"
          title="Redo (Ctrl Shift Z)"
          disabled={!future.length}
          onClick={redo}
        >
          <Redo2 />
        </button>
        <button
          aria-label="Zoom out"
          onClick={() => resize(Math.max(1, zoom - 0.5))}
        >
          <Minus />
        </button>
        <button onClick={() => resize(1)}>{zoom * 100}%</button>
        <button
          aria-label="Zoom in"
          onClick={() => resize(Math.min(5, zoom + 0.5))}
        >
          <Plus />
        </button>
        <button aria-pressed={live} onClick={() => preview(!live)}>
          <Box />
          Live 3D
        </button>
      </div>
      <div className="studioGrid">
        <div className="studioPane">
          <strong>{live ? "Live 3D" : "Source plan"}</strong>
          <div className="studioView">
            {live ? (
              <Suspense fallback="Preparing twin…">
                <Twin uploaded cut furnished={false} plan={p} />
              </Suspense>
            ) : (
              <img alt="Source plan" src={image} />
            )}
          </div>
        </div>
        <div className="studioPane">
          <strong>
            Estimated geometry{" "}
            <span>
              {p.walls.length} walls · {p.doors.length} doors · {p.rooms.length}{" "}
              rooms
            </span>
          </strong>
          <div className="studioView">
            <svg
              aria-label="Correction canvas"
              onClickCapture={() => editor.current?.focus()}
              viewBox={[-3 * u, -3 * u, p.w + 6 * u, p.h + 6 * u].join(" ")}
              style={{
                width: zoom * 100 + "%",
                height: zoom * 100 + "%",
                cursor: tool === "Select" ? "pointer" : "crosshair",
              }}
              onClick={canvas}
            >
              <image href={image} width={p.w} height={p.h} opacity=".23" />
              {p.rooms.map((r) => (
                <polygon
                  key={r.id}
                  data-room={r.id}
                  points={r.polygon.join(" ")}
                  fill={r === room ? "#00a87944" : "#00a87912"}
                  stroke="#008563"
                  strokeWidth={u * 0.38}
                />
              ))}
              {pieces(p).map(({ a, b }, j) => (
                <line
                  key={j}
                  data-wall={j}
                  x1={a[0]}
                  y1={a[1]}
                  x2={b[0]}
                  y2={b[1]}
                  stroke="#2155bf"
                  strokeWidth={u * 0.87}
                />
              ))}
              {p.doors.map((d) => {
                const host = p.walls.find((w) => w.id === d.wall)!,
                  a = at(host, d.start),
                  b = at(host, d.start + d.width);
                return (
                  <line
                    key={d.id}
                    data-door={d.id}
                    x1={a[0]}
                    y1={a[1]}
                    x2={b[0]}
                    y2={b[1]}
                    stroke={door === d ? "#c53513" : "#f38a23"}
                    strokeWidth={u * 1.55}
                  />
                );
              })}
              {markers &&
                tool === "Select" &&
                !selection &&
                issues.map((i, j) => (
                  <g
                    key={j}
                    transform={"translate(" + i.point.join(" ") + ")"}
                    onClick={(e) => {
                      e.stopPropagation();
                      chooseIssue(i);
                    }}
                  >
                    <circle
                      r={u * (active === i ? 2.65 : 1.6)}
                      fill={colors[i.kind]}
                      stroke="white"
                      strokeWidth={u * 0.31}
                    />
                    <text
                      fontSize={u * 1.8}
                      textAnchor="middle"
                      y={u * 0.65}
                      fill="white"
                    >
                      {j + 1}
                    </text>
                  </g>
                ))}
              {wall &&
                (["a", "b"] as const).map((end) => (
                  <circle
                    key={end}
                    r={1.65 * u}
                    cx={wall[end][0]}
                    cy={wall[end][1]}
                    fill="#192f68"
                    stroke="white"
                    strokeWidth={u * 0.4}
                    onClick={(e) => {
                      e.stopPropagation();
                      select({ type: "wall", id: wall.id, end });
                    }}
                  />
                ))}
              {room?.polygon.map(([x, y], vertex) => (
                <circle
                  key={vertex}
                  r={1.4 * u}
                  cx={x}
                  cy={y}
                  fill={selection?.vertex === vertex ? "#f58919" : "#007e64"}
                  stroke="white"
                  strokeWidth={u * 0.35}
                  onClick={(e) => {
                    e.stopPropagation();
                    select({ type: "room", id: room.id, vertex });
                  }}
                />
              ))}
              <polyline
                points={points.join(" ")}
                fill="none"
                stroke="#25875c"
                strokeWidth={u * 0.6}
              />
              {points.map(([x, y], i) => (
                <circle key={i} r={u} cx={x} cy={y} fill="#187e56" />
              ))}
            </svg>
          </div>
        </div>
        <div className="studioList">
          <b>{p.scale === "unknown" ? "Scale unknown" : "Scale calibrated"}</b>
          <p role="status">{error || hint}</p>
          {tool === "Room" && (
            <button
              className="edit"
              disabled={points.length < 3}
              onClick={finishRoom}
            >
              Finish polygon
            </button>
          )}
          {active && (
            <section>
              <b>{active.kind}</b>
              {active.kind === "Loose end" ? (
                active.target ? (
                  <button
                    className="edit"
                    onClick={() =>
                      commit(() =>
                        moveEnd(p, active.id!, active.end!, active.target!),
                      )
                    }
                  >
                    Snap to wall
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      reset("Wall");
                      trace([active.point]);
                    }}
                  >
                    Extend wall
                  </button>
                )
              ) : active.kind === "Room edge" ? (
                <p>Check the highlighted room against the source.</p>
              ) : active.doorId ? (
                <button
                  onClick={() =>
                    commit(() => ({
                      ...p,
                      doors: p.doors.filter(
                        (d) =>
                          d.id !== active.doorId || d.source !== "estimated",
                      ),
                      entrance:
                        p.entrance === active.doorId ? undefined : p.entrance,
                    }))
                  }
                >
                  Remove estimated door · keep wall
                </button>
              ) : (
                <button
                  className="edit"
                  onClick={() => addDoor(active.point, active.width, active.id)}
                >
                  {active.kind === "Window?" ? "Convert to door" : "Place door"}
                </button>
              )}
            </section>
          )}
          {room && (
            <section>
              <b>{room.name}</b>
              <p>Pick a corner, then its new position.</p>
              <button
                onClick={() => {
                  const name = prompt("Room name", room.name);
                  if (name?.trim())
                    commit(() => ({
                      ...p,
                      rooms: p.rooms.map((r) =>
                        r === room ? { ...r, name: name.trim() } : r,
                      ),
                    }));
                }}
              >
                Rename room
              </button>
              {selection?.vertex !== undefined && (
                <button
                  disabled={room.polygon.length <= 3}
                  onClick={() =>
                    polygon(
                      room.polygon.filter((_, j) => j !== selection.vertex),
                    )
                  }
                >
                  Remove corner
                </button>
              )}
            </section>
          )}
          {wall && <p>Pick an endpoint, then click to snap it.</p>}
          {door && (
            <section>
              <b>
                {door.source === "user-confirmed" ? "Measured" : "Estimated"}{" "}
                opening
              </b>
              <p>
                {p.scale === "unknown"
                  ? "Calibrate before verifying"
                  : Math.round(door.width * 1000) + " mm"}
              </p>
              <button
                disabled={p.scale === "unknown"}
                onClick={() => {
                  const m = Number(
                    prompt("Physically verified clear opening in mm"),
                  );
                  if (m > 0)
                    commit(() => ({
                      ...p,
                      doors: p.doors.map((d) =>
                        d === door
                          ? { ...d, width: m / 1000, source: "user-confirmed" }
                          : d,
                      ),
                    }));
                }}
              >
                Confirm width
              </button>
            </section>
          )}
          {selection && (
            <button onClick={remove}>
              <Trash2 />
              Remove {selection.type}
            </button>
          )}
          <div className="studioRow">
            <strong>Review · {issues.length}</strong>
            <button onClick={() => show(!markers)}>
              {markers ? "Hide" : "Show"} pins
            </button>
          </div>
          {!p.rooms.length && (
            <section>
              <p>No rooms yet. Close gaps or trace a room (R).</p>
              <button
                onClick={() =>
                  commit(() => {
                    const rooms = enclosedRooms(p);
                    if (!rooms.length)
                      throw Error(
                        "No closed room found. Check wall ends or trace a room.",
                      );
                    return { ...p, rooms };
                  })
                }
              >
                Find enclosed rooms
              </button>
            </section>
          )}
          {priority.length < allIssues.length && (
            <button
              onClick={() => {
                focus(undefined);
                expand(!expanded);
              }}
            >
              {expanded ? "Hide" : "Show"} {allIssues.length - priority.length}{" "}
              other wall ends (tiny gaps or no snap target)
            </button>
          )}
          {issues.map((i, j) => (
            <button
              className="issue"
              key={j}
              aria-pressed={i === active}
              onClick={() => chooseIssue(i)}
            >
              <b style={{ background: colors[i.kind] }}>{j + 1}</b>
              {i.kind}
            </button>
          ))}
          {!allIssues.length && (
            <p>No flagged regions. Check the draft manually.</p>
          )}
        </div>
      </div>
      <div className="studioFoot">
        Blue walls · Orange doors · Green rooms · Review markers are suggestions
        only. Confirm measurements separately.
      </div>
    </div>
  );
}
