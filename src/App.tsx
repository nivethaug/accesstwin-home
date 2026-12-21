import { standard } from "./navigation";
import type { View } from "./copilot/guide";
import type { Issue } from "./vision/adaptive";
import { Sparkles } from "lucide-react";
import "./copilot/panel.css";
import { defaults } from "./access";
import type { PublicVision } from "./vision/contracts";
declare const __VISION__: PublicVision | null;
declare const __SEGMENT__: boolean;
import { localDetector } from "./harness/profiles/access-twin/tools";
import { usePlanWorkflow } from "./harness/profiles/access-twin/useWorkflow";
import { Progress } from "./harness/profiles/access-twin/Workspace";
import {
  Component,
  lazy,
  Suspense,
  useState,
  useRef,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Accessibility,
  Box,
  Scan,
  Upload,
  ChevronDown,
  MousePointer2,
  PenLine,
  DoorOpen,
  Ruler,
  Undo2,
  Minus,
  Plus,
  Maximize,
  Layers,
  Armchair,
  BedDouble,
  CookingPot,
  Bath,
  PanelLeft,
  ArrowRight,
  Check,
  Download,
  House,
  Grid2x2,
  MoveHorizontal,
} from "lucide-react";
import {
  type Plan,
  doorWidth,
  appendWall,
  type P,
  samples,
  validate,
  scalePlan,
  area,
  length,
} from "./model";
import { Drawing } from "./Drawing";
import {
  authorizeRemote,
  remoteConfig,
  type RemoteSession,
} from "./vision/remote";

const Simulation = lazy(() => import("./Simulation"));
const Copilot = lazy(() => import("./copilot/Panel"));
// An unavailable optional chunk must leave the editor and its undo stack intact.
class CopilotBoundary extends Component<{
  children: ReactNode;
  dismiss: () => void;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="copilot" role="alert">
        Copilot is unavailable. Your plan is still open.
        <button onClick={this.props.dismiss}>Close Copilot</button>
      </div>
    ) : (
      this.props.children
    );
  }
}
const Studio = lazy(() => import("./Studio"));
const Twin = lazy(() => import("./Twin"));
const tools = [MousePointer2, PenLine, DoorOpen, Ruler];
const titles = [
  "Select doorway",
  "Trace wall",
  "Add opening",
  "Calibrate scale",
];
const tips = [
  "Choose an opening to inspect it",
  "Select the two ends of a wall",
  "Click a wall to insert a door",
  "Select two points a known distance apart",
];
export default function App() {
  const [copilot, assist] = useState(false);
  const workspace = useRef<View>(null);
  const [target, aim] = useState<{ point?: P; wall?: string; plan: Plan }>();
  const [extraction, record] = useState<{
    source: string;
    reviewDraft: (p: Plan) => Issue[];
  }>();
  const [initialRoom, startRoom] = useState("");
  const [chair, size] = useState(standard),
    [limits, rules] = useState(defaults);
  const [sim, simulate] = useState(false),
    [outline, trace] = useState<P[]>([]);
  const [cut, cutaway] = useState(true);
  const [index, setIndex] = useState(0),
    [file, setFile] = useState<{ url: string; plan: Plan }>(),
    [history, save] = useState<Plan[]>([samples[0]]),
    [three, show] = useState(false),
    [tool, set] = useState(0),
    [start, mark] = useState<P>(),
    [selected, pick] = useState("D01"),
    [zoom, scale] = useState(1),
    [dim, toggle] = useState(true),
    [room, highlight] = useState(""),
    [message, say] = useState(""),
    [open, expand] = useState(innerWidth > 760);
  const [vision, setVision] = useState<{
    base: Plan;
    plan: Plan;
    url: string;
    details: string;
  }>();
  const [stage, showStage] = useState("");
  const [studio, editStudio] = useState(false);
  const [remote, setRemote] = useState<RemoteSession>();
  const [authPending, setAuthPending] = useState(false);
  const remoteAttempt = useRef(0);
  const input = useRef<HTMLInputElement>(null),
    p = history.at(-1)!,
    d = p.doors.find((d) => d.id === selected);
  const image = index === 3 ? file?.url : undefined;
  const flow = usePlanWorkflow({
    plan: p,
    fixture: !image,
    image,
    chair,
    limits,
  });
  const checked =
    flow.current?.state.status === "complete"
      ? flow.current.state.data
      : undefined;
  async function openCloudStudio() {
    if (!remoteConfig || !image || authPending) return;
    if (
      !confirm(
        "Send a resized copy of this plan to the private AccessTwin AWS inference service? The image is processed in memory and is not stored by the service. Continue for invited noncommercial research only.",
      )
    )
      return;
    const attempt = ++remoteAttempt.current;
    setAuthPending(true);
    try {
      const session = await authorizeRemote(remoteConfig);
      if (attempt !== remoteAttempt.current) return;
      setRemote(session);
      editStudio(true);
    } catch (error) {
      if (attempt === remoteAttempt.current)
        say(
          error instanceof Error
            ? error.message
            : "Cloud sign-in unavailable. Use the correction studio.",
        );
    } finally {
      setAuthPending(false);
    }
  }
  function choose(i: number) {
    trace([]);
    set(i);
    mark(undefined);
    say("");
    highlight("");
    if (i) pick("");
  }
  function reset(i: number, f = file) {
    if (
      history.length > 1 &&
      !confirm(
        "Discard current edits and load another plan? Export JSON first to keep a copy.",
      )
    ) {
      if (i === 3) flow.launch();
      return;
    }
    remoteAttempt.current++;
    aim(undefined);
    record(undefined);
    startRoom("");
    if (i === 3) setFile(f);
    setIndex(i);
    save([i === 3 ? f!.plan : samples[i]]);
    choose(i === 3 ? 3 : 0);
    pick(i === 3 ? "" : "D01");
    scale(1);
    simulate(false);
    show(false);
    if (innerWidth <= 760) expand(false);
  }
  function update(n: Plan) {
    const result = validate.safeParse(n);
    if (!result.success) {
      say(result.error.issues[0].message);
      return false;
    }
    save([...history.slice(-99), result.data]);
    say("");
    return true;
  }
  function click(e: MouseEvent<SVGSVGElement>) {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    const b: P = [pt.x, pt.y];
    if (b[0] < 0 || b[1] < 0 || b[0] > p.w || b[1] > p.h) return;
    if (tool === 7) {
      const nearest = p.walls
        .map((w) => {
          const l = length(w.a, w.b),
            dx = w.b[0] - w.a[0],
            dy = w.b[1] - w.a[1],
            t = Math.max(
              0,
              Math.min(
                1,
                ((b[0] - w.a[0]) * dx + (b[1] - w.a[1]) * dy) / (l * l),
              ),
            );
          return {
            id: w.id,
            gap: length(b, [w.a[0] + dx * t, w.a[1] + dy * t]),
          };
        })
        .sort((a, b) => a.gap - b.gap)[0];
      if (nearest && nearest.gap < 0.2) {
        const doors = p.doors.filter((o) => o.wall !== nearest.id);
        update({
          ...p,
          doors,
          entrance: doors.some((o) => o.id === p.entrance)
            ? p.entrance
            : undefined,
          walls: p.walls.filter((w) => w.id !== nearest.id),
        });
        choose(0);
      }
      return;
    }
    if (tool === 4) {
      trace([...outline, b]);
      return;
    }
    if (tool === 5 || tool === 6) {
      if (!start) {
        mark(b);
        return;
      }
      mark(undefined);
      const x = Math.min(start[0], b[0]),
        y = Math.min(start[1], b[1]),
        u = Math.max(start[0], b[0]),
        v = Math.max(start[1], b[1]);
      if (u - x < 0.03 || v - y < 0.03) return;
      const id = crypto.randomUUID();
      if (tool === 5) {
        const name = prompt("Room name (use Corridor for a passage)");
        if (name)
          update({
            ...p,
            rooms: [
              ...p.rooms,
              {
                name,
                id,
                polygon: [
                  [x, y],
                  [u, y],
                  [u, v],
                  [x, v],
                ],
              },
            ],
          });
      } else if (
        confirm(
          "Confirm this obstacle and its real position? It will block the chair.",
        )
      )
        update({
          ...p,
          rooms: p.rooms.map((r) => ({
            ...r,
            measuredTurn: undefined,
            measuredWidth: undefined,
          })),
          obstacles: [
            ...(p.obstacles ?? []),
            { a: [x, y], b: [u, v], verified: true, id },
          ],
        });
      choose(0);
      return;
    }
    if (tool === 0) {
      pick("");
      highlight("");
      say("");
      return;
    }
    if (tool === 2) {
      const hit = p.walls
        .map((w) => {
          const l = length(w.a, w.b),
            u = (w.b[0] - w.a[0]) / l,
            v = (w.b[1] - w.a[1]) / l,
            x = b[0] - w.a[0],
            y = b[1] - w.a[1],
            t = u * x + v * y;
          return { w, t, l, dist: Math.abs(x * v - y * u) };
        })
        .filter((h) => h.t >= 0 && h.t <= h.l && h.dist < 0.24)
        .sort((a, b) => a.dist - b.dist)[0];
      if (!hit) {
        say("Select a point on a traced wall");
        return;
      }
      const id =
        "D" +
        String(
          Math.max(0, ...p.doors.map((d) => Number(d.id.slice(1)) || 0)) + 1,
        ).padStart(2, "0");
      if (
        update({
          ...p,
          doors: [
            ...p.doors,
            {
              id,
              wall: hit.w.id,
              start: Math.max(0, Math.min(hit.l - 0.8, hit.t - 0.4)),
              width: 0.8,
              source: "estimated",
            },
          ],
        })
      ) {
        choose(0);
        pick(id);
      }
      return;
    }
    if (!start) {
      mark(b);
      return;
    }
    mark(undefined);
    if (length(start, b) < 0.02) return;
    if (tool === 1) update(appendWall(p, start, b));
    else {
      const m = Number(prompt("Known distance in metres"));
      if (m > 0) {
        try {
          update(scalePlan(p, m / length(start, b)));
          choose(1);
        } catch {
          say("Enter a valid distance for a plan up to 100 m.");
        }
      }
    }
  }
  function change(width: number, confirmed = false) {
    if (!d) return;
    update(doorWidth(p, d.id, width, confirmed));
  }
  function mode(t: boolean) {
    simulate(false);
    show(t);
    choose(0);
    scale(1);
    if (innerWidth <= 760) expand(false);
  }
  return (
    <>
      {studio && image && (
        <Suspense fallback="Opening correction studio…">
          <Studio
            base={p}
            image={image}
            unet={remote ?? __SEGMENT__}
            close={() => {
              editStudio(false);
              setRemote(undefined);
            }}
            apply={(next, _seconds, _edits, source, reviewDraft) => {
              if (update(next)) {
                record({ source, reviewDraft });
                editStudio(false);
                setRemote(undefined);
                choose(0);
                say("Check the scale, outline and entrance before assessment.");
              }
            }}
          />
        </Suspense>
      )}
      {vision?.base === p && vision && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setVision(undefined)}
          style={{
            margin: "auto",
            padding: 18,
            maxWidth: "94vw",
            borderRadius: 12,
          }}
        >
          <strong>Review estimated geometry</strong>
          <p>Blue walls · Orange openings · Green rooms</p>
          <img
            alt="Proposed geometry over source plan"
            style={{ maxHeight: "60vh", maxWidth: "84vw", display: "block" }}
            src={vision.url}
          />
          <p>{vision.details}. Verify measurements separately.</p>
          <button
            className="primary"
            onClick={() => {
              if (update(vision.plan)) {
                choose(0);
                setVision(undefined);
                say("Review dimensions and calibrate before use.");
              }
            }}
          >
            Accept draft for editing
          </button>
          <button
            onClick={() => {
              setVision(undefined);
              flow.launch();
            }}
          >
            Discard draft
          </button>
        </dialog>
      )}
      <header>
        <div className="brand">
          <i>
            <House size={23} />
          </i>
          AccessTwin <span>Home</span>
        </div>
        <div className="tabs">
          {[Grid2x2, Box].map((Icon, i) => (
            <button
              key={i}
              aria-pressed={!sim && three === !!i}
              onClick={() => mode(!!i)}
            >
              <Icon size={17} />
              {i ? "3D Twin" : "2D Plan"}
            </button>
          ))}
          <button
            aria-pressed={sim}
            onClick={() => {
              startRoom("");
              choose(0);
              simulate(true);
            }}
          >
            <Accessibility />
            Simulate
          </button>
        </div>
        <div className="actions">
          <button
            className="copilotLaunch"
            aria-expanded={copilot}
            aria-label={copilot ? "Collapse Copilot" : "Open Copilot"}
            title="Copilot"
            onClick={() => assist(!copilot)}
          >
            <Sparkles size={16} />
            <span>Copilot</span>
          </button>
          <button
            title="Export geometry JSON"
            aria-label="Export geometry JSON"
            onClick={() => {
              const link = document.createElement("a");
              link.href = URL.createObjectURL(
                new Blob([JSON.stringify(p, null, 2)], {
                  type: "application/json",
                }),
              );
              link.download = "geometry.json";
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 5000);
            }}
          >
            <Download />
          </button>
          <button className="primary" onClick={() => input.current?.click()}>
            <Upload size={17} />
            Import<span> plan</span>
          </button>
          <input
            hidden
            type="file"
            accept=".png,.jpg,.jpeg,.pdf"
            ref={input}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) {
                expand(true);
                flow.launch({ file: f }, (item) => {
                  if (item.image)
                    reset(3, { url: item.image, plan: item.plan });
                });
              }
            }}
          />
        </div>
      </header>
      {sim ? (
        <Suspense fallback={<p>Loading simulator…</p>}>
          <Simulation
            workspace={workspace}
            initialRoom={initialRoom}
            flow={flow}
            chair={chair}
            size={size}
            limits={limits}
            rules={rules}
            key={index}
            plan={p}
            fixture={!image}
            update={update}
            exit={(id) => {
              mode(false);
              if (id) {
                pick(id);
                expand(true);
              }
            }}
          />
        </Suspense>
      ) : (
        <main>
          {open && (
            <aside>
              <div className="eyebrow">
                {image ? "LOCAL FILE" : "SAMPLE HOME"}
              </div>
              <div className="select">
                <select
                  aria-label="Choose home"
                  value={index}
                  onChange={(e) => reset(+e.target.value)}
                >
                  {[...samples, ...(file ? [file.plan] : [])].map((s, i) => (
                    <option key={i} value={i}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={17} />
              </div>
              <div className="meta">
                {p.scale === "unknown"
                  ? "Scale unknown"
                  : (p.w * p.h).toFixed(1) + " m²"}{" "}
                <b>·</b> {p.walls.length} walls <b>·</b> {p.doors.length} doors
              </div>
              <Progress flow={flow} />
              <hr />
              {!image ? (
                <>
                  <h2>
                    Rooms <small>{p.rooms.length}</small>
                  </h2>
                  {p.rooms.map((r, i) => {
                    const Icon = [
                      Armchair,
                      BedDouble,
                      CookingPot,
                      Bath,
                      DoorOpen,
                      BedDouble,
                    ][i];
                    return (
                      <button
                        className={"row " + (room === r.id ? "active" : "")}
                        key={r.id}
                        onClick={() => {
                          mode(false);
                          highlight(r.id);
                          pick("");
                        }}
                      >
                        <i className={"color" + i}>
                          <Icon size={17} />
                        </i>
                        {r.name}
                        <span>{area(r.polygon).toFixed(1)} m²</span>
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  <p>
                    Local tracing ·{" "}
                    {p.scale === "unknown"
                      ? "Set a known length first."
                      : "Scale calibrated."}{" "}
                    Use the pen to trace walls, then place doors.
                  </p>
                  <button
                    className="primary"
                    disabled={
                      flow.current?.state.status === "running" || authPending
                    }
                    onClick={() => {
                      setRemote(undefined);
                      editStudio(true);
                    }}
                  >
                    Correction studio
                  </button>
                  {remoteConfig && (
                    <button
                      className="edit"
                      disabled={
                        authPending || flow.current?.state.status === "running"
                      }
                      onClick={() => void openCloudStudio()}
                    >
                      {authPending
                        ? "Waiting for sign-in…"
                        : "Cloud U-Net · research"}
                    </button>
                  )}
                  {import.meta.env.DEV && __SEGMENT__ && (
                    <button
                      className="edit"
                      disabled={
                        !!p.walls.length ||
                        flow.current?.state.status === "running"
                      }
                      onClick={async () => {
                        const { segmentationProvider } =
                          await import("./vision/segment");
                        let url = "";
                        const provider = segmentationProvider((src) => {
                          url = src;
                        });
                        flow.launch(
                          { provider, maxActiveMs: 30000 },
                          ({ plan, extractionError }) => {
                            if (!extractionError && url && plan.walls.length)
                              setVision({
                                base: p,
                                plan,
                                url,
                                details:
                                  "Local U-Net · Check every opening and room boundary",
                              });
                          },
                        );
                      }}
                    >
                      Segment plan locally
                    </button>
                  )}
                  {import.meta.env.DEV && __VISION__ && (
                    <>
                      <button
                        className="edit"
                        disabled={
                          !!p.walls.length ||
                          flow.current?.state.status === "running"
                        }
                        onClick={async () => {
                          const config = __VISION__!;
                          const { visionProvider } =
                            await import("./vision/client");
                          let url = "",
                            details = "";
                          const provider = visionProvider(
                            config,
                            (src, note) => {
                              url = src;
                              details = note;
                            },
                            showStage,
                          );
                          showStage("");
                          flow.launch(
                            { provider, maxActiveMs: config.maxMs },
                            ({ plan }) => {
                              if (url && plan.walls.length)
                                setVision({ base: p, plan, url, details });
                              else choose(p.scale === "unknown" ? 3 : 1);
                            },
                          );
                        }}
                      >
                        Vision draft
                      </button>
                      {stage && flow.current?.state.status === "running" && (
                        <small>{stage}</small>
                      )}
                    </>
                  )}
                  <button
                    className="edit"
                    disabled={!!p.walls.length}
                    onClick={() =>
                      flow.launch({ provider: localDetector }, ({ plan }) => {
                        if (!plan.walls.length) {
                          choose(p.scale === "unknown" ? 3 : 1);
                          return;
                        }
                        if (update(plan)) {
                          choose(0);
                          say("Draft only · Check every wall and opening");
                          if (innerWidth <= 760) expand(false);
                        }
                      })
                    }
                  >
                    <Scan />
                    Detect straight walls
                  </button>
                  <p className="meta">
                    Experimental · Trace manually for best results. This
                    detector can miss walls and mistake windows for doors.
                  </p>
                </>
              )}
              <hr />
              <h2>
                Door openings <small>{p.doors.length}</small>
              </h2>
              <div className="chips">
                {p.doors.map((x) => (
                  <button
                    key={x.id}
                    aria-pressed={x.id === selected}
                    onClick={() => {
                      choose(0);
                      pick(x.id);
                    }}
                  >
                    {x.id}
                  </button>
                ))}
              </div>
              {d && (
                <section>
                  <strong>
                    {!image
                      ? ["Bathroom", "Bedroom", "Main entry", "Bedroom 2"][
                          Number(d.id.slice(1)) - 1
                        ] || d.id
                      : d.id}{" "}
                    door
                  </strong>
                  <div className="meta">
                    Opening width ·{" "}
                    {p.scale === "unknown"
                      ? "Unscaled"
                      : !image && d.source === "calculated"
                        ? "Sample"
                        : d.source}
                  </div>
                  {p.scale !== "unknown" && (
                    <>
                      <div className="step">
                        <button
                          aria-label="Decrease width"
                          onClick={() => change(d.width - 0.01)}
                        >
                          <Minus />
                        </button>
                        <b>{Math.round(d.width * 1000)} mm</b>
                        <button
                          aria-label="Increase width"
                          onClick={() => change(d.width + 0.01)}
                        >
                          <Plus />
                        </button>
                      </div>
                      <button
                        className="edit"
                        onClick={() => {
                          const n = Number(
                            prompt(
                              "Physically verified opening width in mm",
                              String(Math.round(d.width * 1000)),
                            ),
                          );
                          if (n > 0) change(n / 1000, true);
                        }}
                      >
                        {d.source === "user-confirmed" ? (
                          <Check />
                        ) : (
                          <MoveHorizontal />
                        )}
                        Set measured width
                      </button>
                    </>
                  )}
                  <button
                    className="edit"
                    onClick={() => {
                      update({
                        ...p,
                        entrance: p.entrance === d.id ? undefined : p.entrance,
                        doors: p.doors.filter((v) => v.id !== d.id),
                      });
                      pick("");
                    }}
                  >
                    Remove opening
                  </button>
                </section>
              )}
              {!three && (
                <>
                  <hr />
                  <h2>Navigation geometry</h2>
                  {image && (
                    <>
                      <button
                        className="edit"
                        onClick={() => {
                          choose(4);
                          if (innerWidth <= 760) expand(false);
                        }}
                      >
                        Trace building outline
                      </button>
                      <button
                        className="edit"
                        onClick={() => {
                          choose(7);
                          if (innerWidth <= 760) expand(false);
                        }}
                      >
                        Remove wall and its openings
                      </button>
                      <button
                        className="edit"
                        onClick={() => {
                          choose(5);
                          if (innerWidth <= 760) expand(false);
                        }}
                      >
                        Mark room rectangle
                      </button>
                    </>
                  )}
                  {p.scale !== "unknown" && (
                    <button
                      className="edit"
                      onClick={() => {
                        choose(6);
                        if (innerWidth <= 760) expand(false);
                      }}
                    >
                      Mark verified obstacle
                    </button>
                  )}
                  {(image || !p.entrance) && (
                    <label>
                      Entrance
                      <select
                        aria-label="Entrance door"
                        value={p.entrance ?? ""}
                        onChange={(e) =>
                          update({
                            ...p,
                            entrance: e.target.value || undefined,
                          })
                        }
                      >
                        <option value="">Choose exterior door</option>
                        {p.doors.map((o) => (
                          <option key={o.id}>{o.id}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              <footer>
                <Layers /> In memory only · Export to keep edits
              </footer>
            </aside>
          )}
          <article className={three ? "three" : ""}>
            <div className="top">
              <button aria-label="Toggle sidebar" onClick={() => expand(!open)}>
                <PanelLeft />
              </button>
              <strong>{three ? "Digital twin" : "Floor plan"}</strong>
              <span> / </span>Ground floor
            </div>
            {three ? (
              <button
                className="dims"
                aria-pressed={cut}
                onClick={() => cutaway(!cut)}
              >
                <Layers />
                Cutaway
              </button>
            ) : (
              <button
                className="dims"
                aria-pressed={dim}
                onClick={() => toggle(!dim)}
              >
                <Scan />
                Dimensions
              </button>
            )}
            {three ? (
              <Suspense fallback={<p>Preparing geometry…</p>}>
                <Twin
                  chair={chair}
                  destination={room}
                  navigation={checked?.nav}
                  spans={checked?.generated}
                  uploaded={!!image}
                  cut={cut}
                  key={index}
                  plan={p}
                />
              </Suspense>
            ) : (
              <div className="sheet">
                <svg
                  aria-label="Editable floor plan"
                  style={{
                    width: zoom * 100 + "%",
                    height: zoom * 100 + "%",
                    cursor: tool ? "crosshair" : "default",
                  }}
                  viewBox={[-0.94, -0.88, p.w + 1.64, p.h + 1.44].join(" ")}
                  onClick={click}
                >
                  <g pointerEvents={tool === 0 ? "auto" : "none"}>
                    <Drawing
                      p={p}
                      image={image}
                      selected={selected}
                      room={room}
                      dim={dim}
                      choose={(id) => {
                        if (!tool) {
                          choose(0);
                          pick(id);
                          expand(true);
                        }
                      }}
                    />
                  </g>
                  {copilot && target?.plan === p && (
                    <g pointerEvents="none">
                      {p.walls
                        .filter((w) => w.id === target.wall)
                        .map((w) => (
                          <line
                            key={w.id}
                            x1={w.a[0]}
                            y1={w.a[1]}
                            x2={w.b[0]}
                            y2={w.b[1]}
                            stroke="#265ce6"
                            opacity=".6"
                            strokeWidth={p.w * 0.012}
                          />
                        ))}
                      {target.point && (
                        <circle
                          cx={target.point[0]}
                          cy={target.point[1]}
                          r={p.w * 0.018}
                          stroke="#cc4900"
                          strokeWidth={p.w * 0.004}
                          fill="#ffae3144"
                        />
                      )}
                    </g>
                  )}
                  {image &&
                    p.rooms.map((r) => (
                      <g key={r.id}>
                        <polygon
                          points={r.polygon.join(" ")}
                          stroke="#275ce6"
                          strokeWidth=".03"
                          fill={r.id === room ? "#275ce659" : "#275ce61a"}
                        />
                        <text
                          x={r.polygon[0][0]}
                          y={r.polygon[0][1] + 0.23}
                          fontSize=".19"
                        >
                          {r.name}
                        </text>
                      </g>
                    ))}
                  {p.boundary && (
                    <polygon
                      points={p.boundary.join(" ")}
                      fill="none"
                      stroke="#009877"
                      strokeWidth=".045"
                    />
                  )}
                  {p.obstacles
                    ?.filter((o) => o.verified)
                    .map((o) => (
                      <rect
                        key={o.id}
                        x={o.a[0]}
                        y={o.a[1]}
                        width={o.b[0] - o.a[0]}
                        height={o.b[1] - o.a[1]}
                        fill="#b55930cc"
                      />
                    ))}
                  {tool === 4 && (
                    <polyline
                      points={outline.join(" ")}
                      fill="none"
                      stroke="#03a57a"
                      strokeWidth=".05"
                    />
                  )}
                  {start && (
                    <circle
                      cx={start[0]}
                      cy={start[1]}
                      r=".08"
                      fill="#205fff"
                    />
                  )}
                </svg>
              </div>
            )}
            <div className="hint" role="status">
              {tool === 4 ? (
                <button
                  style={{ pointerEvents: "auto", background: "white" }}
                  disabled={outline.length < 3}
                  onClick={() => {
                    if (update({ ...p, boundary: outline })) choose(0);
                  }}
                >
                  Finish outline · {outline.length} points
                </button>
              ) : tool === 7 ? (
                "Select a wall to remove"
              ) : tool > 4 ? (
                "Choose two opposite corners"
              ) : (
                message ||
                (three
                  ? "Drag to orbit · Scroll to zoom"
                  : tool && start
                    ? "Choose the second point"
                    : tips[tool])
              )}
            </div>
            {!three && (
              <>
                <div className="tools">
                  {tools.map((Icon, i) => (
                    <button
                      key={i}
                      title={titles[i]}
                      aria-label={titles[i]}
                      aria-pressed={tool === i}
                      onClick={() => choose(i)}
                    >
                      <Icon />
                    </button>
                  ))}
                  <em />
                  <button
                    title="Undo"
                    aria-label="Undo"
                    disabled={history.length === 1 && !start}
                    onClick={() => {
                      if (!start) save(history.slice(0, -1));
                      choose(tool);
                    }}
                  >
                    <Undo2 />
                  </button>
                </div>
                <div className="zoom">
                  <button
                    aria-label="Zoom out"
                    onClick={() => scale(Math.max(0.5, zoom - 0.25))}
                  >
                    <Minus />
                  </button>
                  {Math.round(zoom * 100)}%
                  <button
                    aria-label="Zoom in"
                    onClick={() => scale(Math.min(4, zoom + 0.25))}
                  >
                    <Plus />
                  </button>
                  <button aria-label="Fit plan" onClick={() => scale(1)}>
                    <Maximize />
                  </button>
                </div>
              </>
            )}
            {open && (
              <button
                className="close"
                aria-label="Close inspector"
                onClick={() => expand(false)}
              >
                <ArrowRight />
              </button>
            )}
          </article>
        </main>
      )}
      {copilot && (
        <CopilotBoundary dismiss={() => assist(false)}>
          <Suspense fallback={<div role="status">Opening Copilot…</div>}>
            <Copilot
              key={index}
              reviewDraft={extraction?.reviewDraft}
              context={{
                plan: p,
                fixture: !image,
                chair,
                limits,
                room,
                door: d?.id ?? "",
                previous: history.at(-2),
                confirmed: !!flow.current?.state.data.confirmed,
                issues: [],
                source: extraction?.source,
                scenario: "Current",
                status: sim ? "Simulation" : three ? "3D Twin" : "Editing",
              }}
              view={() => (sim ? workspace.current : null)}
              close={() => {
                assist(false);
                aim(undefined);
              }}
              update={(n) => {
                if (!update(n)) return false;
                mode(false);
                aim(undefined);
                return true;
              }}
              undo={() => {
                save(history.slice(0, -1));
                mode(false);
                pick("");
                aim(undefined);
              }}
              size={size}
              focus={(t) => {
                if (sim && t.room && !t.point && !t.wall) {
                  workspace.current?.select(t.room);
                  return;
                }
                if (sim || t.point || t.wall || (three && !t.room)) mode(false);
                choose(0);
                pick(t.door ?? "");
                highlight(t.room ?? "");
                aim({ ...t, plan: p });
              }}
              run={(id) => {
                if (sim) {
                  if (id) workspace.current?.select(id);
                } else {
                  choose(0);
                  startRoom(id ?? "");
                  simulate(true);
                }
              }}
              action={(a) => {
                if (a === "import") input.current?.click();
                else if (a === "studio") {
                  setRemote(undefined);
                  editStudio(true);
                } else {
                  mode(false);
                  choose(3);
                  assist(false);
                }
              }}
            />
          </Suspense>
        </CopilotBoundary>
      )}
    </>
  );
}
