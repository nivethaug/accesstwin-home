import {
  useWorkflow,
  type WorkspaceFlow,
} from "./harness/profiles/access-twin/useWorkflow";
import { Progress } from "./harness/profiles/access-twin/Workspace";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import type { View } from "./copilot/guide";
import {
  ArrowUp,
  ArrowDown,
  RotateCcw,
  RotateCw,
  PanelLeft,
  Play,
  RefreshCcw,
  Check,
  ChevronRight,
  X,
  Printer,
} from "lucide-react";
import type { Plan } from "./model";
import { routeMap, blocked, type Chair, type Pose } from "./navigation";
import { type Limits, audit, mm, kinds, defaultProposalWidth } from "./access";
import {
  AccessibilityAssessment,
  MeasurementChecklist,
  type Comparison,
} from "./Assessment";
import Twin from "./Twin";
import riderUrl from "./assets/wheelchair-push.glb?url";
import "./simulation.css";
function NumberField({
  name,
  value,
  change,
  min = 300,
  max = 4000,
}: {
  name: string;
  value: number;
  change: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <label>
      {name}
      <input
        type="number"
        key={value}
        defaultValue={mm(value)}
        min={min}
        max={max}
        step={10}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const v = Number(e.target.value);
          if (v >= min && v <= max && v !== mm(value))
            change(Math.round(v) / 1000);
          else e.target.value = String(mm(value));
        }}
      />
    </label>
  );
}
const cameras = ["Isometric", "Follow", "Eye level", "Top down"];
const panelNames = ["Drive", "Checks", "AutoFix"];
export default function Simulation({
  workspace,
  initialRoom,
  flow,
  chair,
  size,
  limits,
  rules,
  plan,
  fixture,
  update,
  exit,
}: {
  workspace?: Ref<View>;
  initialRoom?: string;
  flow: WorkspaceFlow;
  chair: Chair;
  size: (v: Chair) => void;
  limits: Limits;
  rules: (l: Limits) => void;
  plan: Plan;
  fixture: boolean;
  update: (p: Plan) => boolean;
  exit: (door?: string) => void;
}) {
  const [furnished, furnish] = useState(false);
  const [ready, setReady] = useState(false);
  const [assessment, showAssessment] = useState(false);
  const [tab, setTab] = useState(0),
    [view, camera] = useState(cameras[0]),
    [room, select] = useState(initialRoom || plan.rooms[0]?.id || ""),
    [door, pick] = useState(plan.doors[0]?.id ?? ""),
    [width, setWidth] = useState(defaultProposalWidth),
    [compare, preview] = useState(false),
    [open, expand] = useState(innerWidth > 760),
    [status, report] = useState("At entrance"),
    [original, keep] = useState<Plan>();
  const keys = useRef(new Set<string>()),
    cursor = useRef(-1),
    position = useRef<Pose | undefined>(undefined);
  const base = original ?? plan;
  const before = useMemo(
    () => routeMap(base, chair, !fixture),
    [base, chair, fixture],
  );
  const requested = tab === 2 || compare || !!original;
  const approved = !!original || !!flow.current?.state.data.confirmed;
  const input = useMemo(
    () =>
      requested
        ? {
            plan: base,
            chair,
            limits,
            fixture,
            fix: { door, width },
            confirmed: approved,
          }
        : null,
    [requested, base, chair, limits, fixture, door, width, approved],
  );
  const review = useWorkflow(input);
  const state = review.current?.state;
  const proposal = state?.data.proposal;
  const proposed = proposal?.plan;
  const after = proposal?.nav;
  const p = compare && proposed ? proposed : base,
    nav = compare && after ? after : before;
  // Manual driving and measurements stay available while review is pending.
  const reviewed = original
    ? state?.data.findings
    : flow.current?.state.data.findings;
  const findings = useMemo(
    () =>
      compare && proposal
        ? proposal.findings
        : (reviewed ?? audit(base, limits, fixture)),
    [compare, proposal, reviewed, base, limits, fixture],
  );
  const d = base.doors.find((x) => x.id === door);
  const proposedDoor = proposed?.doors.find((x) => x.id === door);
  const originalFindings = useMemo(
    () => (proposed ? audit(base, limits, fixture) : []),
    [proposed, base, limits, fixture],
  );
  const comparison: Comparison | undefined =
    d && proposedDoor && proposal && after
      ? {
          door,
          originalWidth: d.width,
          proposedWidth: proposedDoor.width,
          before,
          after,
          originalFindings,
          proposedFindings: proposal.findings,
          verified: state?.status === "complete",
          applied: !!original,
        }
      : undefined;
  useImperativeHandle(workspace, () => ({
    plan: p,
    room,
    status,
    comparison,
    select,
    scenario:
      compare && proposed ? "Proposed" : original ? "Original" : "Current",
    report: () => showAssessment(true),
  }));
  const destination = p.rooms.find((r) => r.id === room);
  const path = nav.routes.get(room);
  const reason = nav.reason || (!path ? blocked(p, room, chair) : "");
  function reset() {
    position.current = nav.start;
    cursor.current = -1;
    keys.current.clear();
    report(nav.start ? "At entrance" : "No start");
  }
  useEffect(() => {
    position.current = nav.start;
    cursor.current = -1;
    keys.current.clear();
    const id = requestAnimationFrame(() =>
      report(nav.start ? "At entrance" : "No start"),
    );
    return () => cancelAnimationFrame(id);
  }, [nav, room]);
  useEffect(() => {
    const set = keys.current;
    function down(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      )
        return;
      const k = e.key.toLowerCase();
      if (
        [
          "w",
          "s",
          "a",
          "d",
          "arrowup",
          "arrowdown",
          "arrowleft",
          "arrowright",
        ].includes(k)
      ) {
        e.preventDefault();
        set.add(k);
      }
    }
    const up = (e: KeyboardEvent) => set.delete(e.key.toLowerCase());
    const blur = () => set.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      set.clear();
    };
  }, []);
  function play() {
    if (status === "Navigating") {
      report("Paused");
      return;
    }
    if (!path) return;
    if (status !== "Paused") {
      position.current = nav.start;
      cursor.current = 0;
    }
    keys.current.clear();
    report("Navigating");
    if (innerWidth <= 760) expand(false);
  }
  function measure(f: (typeof findings)[number]) {
    const text = prompt(f.instruction + " Enter a verified value in mm.");
    if (!text || !(+text > 0 && +text <= 100000)) return;
    const v = +text / 1000;

    update({
      ...plan,
      rooms: plan.rooms.map((r) =>
        r.id !== f.id
          ? r
          : { ...r, [f.kind === "turn" ? "measuredTurn" : "measuredWidth"]: v },
      ),
    });
  }
  const ride = {
    ready: () => setReady(true),
    asset: riderUrl,
    chair,
    nav,
    room,
    view,
    keys,
    cursor,
    position,
    report,
    status,
    commit: (q: Pose, i: number) => {
      position.current = q;
      cursor.current = i;
    },
  };
  return (
    <main className="sim">
      {assessment && (
        <AccessibilityAssessment
          plan={p}
          chair={chair}
          limits={limits}
          fixture={fixture}
          findings={findings}
          routes={nav}
          comparison={comparison}
          scenario={
            compare && proposed
              ? "Proposed scenario"
              : original
                ? "Original scenario"
                : "Current scenario"
          }
          close={() => showAssessment(false)}
        />
      )}
      {open && (
        <aside>
          <div className="simTitle">
            <div>
              <div className="eyebrow">SIMULATION</div>
              <h2>{plan.name}</h2>
            </div>
            <button aria-label="Hide settings" onClick={() => expand(false)}>
              <X />
            </button>
          </div>
          <div className="seg">
            {panelNames.map((n, i) => (
              <button
                key={n}
                aria-pressed={tab === i}
                onClick={() => setTab(i)}
              >
                {n}
              </button>
            ))}
          </div>
          <Progress flow={requested ? review : flow} />
          {tab === 0 ? (
            <>
              <div className="heading">
                Wheelchair <span>mm</span>
              </div>
              <div className="nums">
                <NumberField
                  name="Width"
                  max={1500}
                  value={chair.width}
                  change={(width) => size({ ...chair, width })}
                />
                <NumberField
                  name="Length"
                  max={2200}
                  value={chair.length}
                  change={(length) => size({ ...chair, length })}
                />
              </div>
              <div className="heading">
                Destination{" "}
                <span>
                  {nav.routes.size} / {p.rooms.length} reachable
                </span>
              </div>
              {p.rooms.map((r) => (
                <button
                  key={r.id}
                  onClick={() => select(r.id)}
                  aria-pressed={r.id === room}
                  className="dest"
                >
                  <b className={nav.routes.has(r.id) ? "pass" : "fail"} />
                  {r.name}
                  <span>{nav.routes.has(r.id) ? "Reachable" : "No route"}</span>
                  <ChevronRight />
                </button>
              ))}
              {!p.rooms.length && (
                <button className="edit" onClick={() => exit()}>
                  Mark rooms in 2D
                </button>
              )}
              {reason && <p className="warning">{reason}</p>}
              <button className="primary wide" disabled={!path} onClick={play}>
                <Play />
                {status === "Navigating"
                  ? "Pause"
                  : status === "Paused"
                    ? "Resume"
                    : "Start route"}
              </button>
              <button className="edit" onClick={reset}>
                <RefreshCcw />
                Reset to entrance
              </button>
              <hr />
              <p className="meta">
                W / S to drive · A / D to steer. Arrow keys also work. Only
                verified obstacles and walls block movement. Decorative
                furniture is {furnished ? "visual only." : "hidden."}
              </p>
              <p className="meta">
                Routes use the modeled dimensions, including estimates. A route
                does not guarantee guideline clearance.
              </p>
            </>
          ) : tab === 1 ? (
            <>
              <div className="heading">
                Planning thresholds <span>mm</span>
              </div>
              <div className="nums">
                {(["door", "corridor", "turn"] as const).map((k) => (
                  <NumberField
                    key={k}
                    name={k === "turn" ? "Turn" : kinds[k]}
                    value={limits[k]}
                    change={(v) => rules({ ...limits, [k]: v })}
                  />
                ))}
              </div>
              <p className="meta">
                Custom targets for planning only.{" "}
                {fixture
                  ? "Fixture values refer to this example only."
                  : "Estimates require a physical check."}
              </p>
              <div className="totals">
                {["PASS", "FAIL", "MEASURE"].map((s) => (
                  <span className={s} key={s}>
                    {findings.filter((f) => f.status === s).length} {s}
                  </span>
                ))}
              </div>
              <MeasurementChecklist
                plan={p}
                fixture={fixture}
                findings={findings}
              />
              <button className="edit" onClick={() => showAssessment(true)}>
                <Printer />
                Print accessibility assessment
              </button>
              {findings.map((f) => (
                <details key={f.id + f.kind}>
                  <summary>
                    <span>
                      {kinds[f.kind]} · {f.name}
                    </span>
                    <small className={f.status}>{f.status}</small>
                  </summary>
                  <div className="meta">
                    {f.source} ·{" "}
                    {f.value === undefined ? "Unknown" : mm(f.value) + " mm"} /{" "}
                    {mm(f.limit)} mm target
                  </div>
                  <p>
                    {f.status === "PASS"
                      ? "Meets this target."
                      : f.status === "FAIL"
                        ? "Below this target."
                        : "Unverified clearance."}{" "}
                    {f.instruction}
                  </p>
                  {f.kind === "door" ? (
                    <>
                      <button className="edit" onClick={() => exit(f.id)}>
                        Measure in 2D
                      </button>
                      <button
                        className="edit"
                        onClick={() => {
                          if (!original) {
                            pick(f.id);
                            setWidth(
                              Math.max(
                                limits.door,
                                chair.width + 0.1,
                                (f.value ?? 0) + 0.1,
                              ),
                            );
                            preview(false);
                          }
                          setTab(2);
                        }}
                      >
                        Open AutoFix
                      </button>
                    </>
                  ) : f.id && !compare && !original ? (
                    <button className="edit" onClick={() => measure(f)}>
                      Record measurement
                    </button>
                  ) : null}
                </details>
              ))}
            </>
          ) : (
            <>
              <div className="heading">Widen an opening</div>
              <select
                aria-label="Door to widen"
                disabled={!!original}
                value={door}
                onChange={(e) => {
                  pick(e.target.value);
                  preview(false);
                }}
              >
                {base.doors.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} · {mm(o.width)} mm
                  </option>
                ))}
              </select>
              {!original && (
                <div className="nums">
                  <NumberField
                    name="Proposed opening (mm)"
                    value={width}
                    change={setWidth}
                  />
                </div>
              )}
              {d && after && proposed ? (
                <>
                  <div className="compare">
                    {[before, after].map((n, i) => (
                      <button
                        key={i}
                        aria-pressed={compare === !!i}
                        onClick={() => preview(!!i)}
                      >
                        {i ? "Proposed" : "Original"}
                        <strong>
                          {mm(i ? (proposedDoor?.width ?? width) : d.width)} mm
                        </strong>
                        <span>
                          {n.routes.size} / {p.rooms.length} rooms
                        </span>
                        <span>
                          {(i ? (proposedDoor?.width ?? width) : d.width) >=
                          limits.door
                            ? "Meets"
                            : "Below"}{" "}
                          target (modeled)
                        </span>
                        <span>
                          {i
                            ? "Estimate"
                            : comparison?.originalFindings.find(
                                (f) => f.kind === "door" && f.id === door,
                              )?.source}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="meta">
                    Target {mm(limits.door)} mm. Proposed dimensions are
                    estimates. Recheck the available clearance on site.
                  </p>
                  <button className="edit" onClick={() => showAssessment(true)}>
                    <Printer />
                    Print accessibility assessment
                  </button>
                  {p.rooms.map((r) => (
                    <button
                      key={r.id}
                      className="dest"
                      aria-pressed={r.id === room}
                      onClick={() => select(r.id)}
                    >
                      {r.name}
                      <span>
                        {before.routes.has(r.id) ? "Yes" : "No"} →{" "}
                        {after.routes.has(r.id) ? "Yes" : "No"}
                      </span>
                    </button>
                  ))}
                  <button
                    className="primary wide"
                    disabled={!!original || state?.status !== "complete"}
                    onClick={() => {
                      if (state?.status === "complete" && update(proposed)) {
                        keep(base);
                        preview(true);
                      }
                    }}
                  >
                    <Check />
                    {original ? "Applied to new scenario" : "Apply proposal"}
                  </button>
                  <button
                    className="edit"
                    onClick={() => {
                      preview(true);
                      setTab(0);
                    }}
                  >
                    Navigate proposal
                  </button>
                  <p className="meta">
                    Preview only until applied. The original stays in 2D undo
                    history. Wall fit does not establish structural safety.
                  </p>
                </>
              ) : null}
            </>
          )}
        </aside>
      )}
      <article className="three">
        <div className="viewModes">
          <div className="seg" role="group" aria-label="Scenario">
            <button
              aria-pressed={!compare || !proposed}
              onClick={() => preview(false)}
            >
              Original
            </button>
            <button
              aria-label="Preview AutoFix"
              aria-pressed={compare && !!proposed}
              onClick={() => {
                preview(true);
                if (
                  !d ||
                  d.width >= width ||
                  plan.scale === "unknown" ||
                  !before.start
                ) {
                  expand(true);
                  setTab(2);
                }
              }}
            >
              AutoFix
            </button>
          </div>
          <div className="seg" role="group" aria-label="Visualization">
            <button aria-pressed={!furnished} onClick={() => furnish(false)}>
              Clearance
            </button>
            <button aria-pressed={furnished} onClick={() => furnish(true)}>
              Furnished
            </button>
          </div>
        </div>
        <div className="cam">
          {!open && (
            <button aria-label="Show settings" onClick={() => expand(true)}>
              <PanelLeft />
            </button>
          )}
          <div className="seg">
            {cameras.map((c) => (
              <button
                key={c}
                aria-pressed={view === c}
                onClick={() => camera(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <Twin
          plan={p}
          uploaded={!fixture}
          cut={view !== "Eye level"}
          ride={ride}
          furnished={furnished}
        />
        {furnished && (
          <span className="visualOnly">Furniture is visual only</span>
        )}
        <div className="routebar">
          <div>
            <strong>
              {compare ? "Proposal · " : original ? "Original · " : ""}
              {destination?.name ?? "Manual"}
            </strong>
            <span role="status">
              {nav.reason ||
                (!path && status === "At entrance" ? "No route" : status)}
            </span>
          </div>
          <button
            aria-label="Play or pause route"
            disabled={!path}
            onClick={play}
          >
            {status === "Navigating" ? "Ⅱ" : <Play />}
          </button>
          <button aria-label="Reset chair" onClick={reset}>
            <RefreshCcw />
          </button>
        </div>
        <div
          className="pad"
          style={{ visibility: ready ? "visible" : "hidden" }}
        >
          {[RotateCcw, ArrowUp, ArrowDown, RotateCw].map((Icon, i) => {
            const k = "awsd"[i];
            return (
              <button
                key={k}
                aria-label={
                  ["Turn left", "Forward", "Reverse", "Turn right"][i]
                }
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  keys.current.add(k);
                }}
                onLostPointerCapture={() => keys.current.delete(k)}
                onPointerCancel={() => keys.current.delete(k)}
                onPointerUp={() => keys.current.delete(k)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <Icon />
              </button>
            );
          })}
        </div>
      </article>
    </main>
  );
}
