import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ArrowUp, Sparkles, X, Check, LoaderCircle } from "lucide-react";
import {
  guideRun,
  interpretLocal,
  stage,
  type Project,
  type View,
  type Command,
} from "./guide";
import {
  interpret,
  providerEnabled,
  guidanceNames,
  isIntent,
  type Intent,
} from "./provider";
import { AccessibilityAssessment, type Comparison } from "../Assessment";
import type { Plan } from "../model";
import { mm } from "../access";

type Run = ReturnType<typeof guideRun>;
type Result = NonNullable<Run["state"]["data"]["reply"]>;
type Props = {
  context: Project;
  reviewDraft?: (plan: Plan) => Project["issues"];
  view: () => View | null;
  close: () => void;
  update: (p: Plan) => boolean;
  undo: () => void;
  size: (c: Project["chair"]) => void;
  focus: (target: Pick<Result, "door" | "room" | "wall" | "point">) => void;
  run: (id?: string) => void;
  action: (a: "import" | "studio" | "scale") => void;
};
type Session = { command: Command; run: Run; project: Project; reply: Result };
type Line = { user?: boolean; text: string };
function live(props: Props) {
  const view = props.view(),
    c = props.context;
  return view
    ? {
        ...c,
        plan: view.plan,
        room: view.room,
        status: view.status,
        scenario: view.scenario,
        door: "",
        issues: view.plan === c.plan ? c.issues : [],
      }
    : c;
}
function same(a: Project, b: Project) {
  return (
    a.plan === b.plan &&
    a.chair === b.chair &&
    a.limits === b.limits &&
    a.scenario === b.scenario &&
    a.previous === b.previous
  );
}
function Fields({
  card,
  preview,
}: {
  card: Session;
  preview: (cmd: Command) => void;
}) {
  const form = card.reply.form;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      n = (key: string) => Number(data.get(key));
    const width = n("width") / 1000;
    const door = card.reply.door ?? card.command.door;
    if (form === "wall")
      preview({
        tool: "add_wall",
        points: [
          [n("x1"), n("y1")],
          [n("x2"), n("y2")],
        ],
      });
    else if (form === "door")
      preview({
        tool: "add_door",
        wall: String(data.get("wall")),
        width,
        offset: n("offset") / 1000,
      });
    else if (form === "chair")
      preview({
        tool: "set_wheelchair_dimensions",
        width,
        length: n("length") / 1000,
      });
    else
      preview({
        tool: form === "measure" ? "confirm_measurement" : "update_door_width",
        door,
        width,
      });
  };
  const field = (
    key: string,
    label: string,
    min = 1,
    max = 100000,
    step = 1,
  ) => (
    <label key={key}>
      {label}
      <input
        required
        name={key}
        type="number"
        min={min}
        max={max}
        step={step}
        inputMode="decimal"
      />
    </label>
  );
  const p = card.project.plan;
  return (
    <form className="cpCard" onSubmit={submit}>
      <strong>
        {form === "measure" ? "Confirm a measurement" : "Enter dimensions"}
      </strong>
      {form === "wall" ? (
        <>
          {" "}
          {field("x1", "Start X (m)", 0, p.w, 0.001)}
          {field("y1", "Start Y (m)", 0, p.h, 0.001)}
          {field("x2", "End X (m)", 0, p.w, 0.001)}
          {field("y2", "End Y (m)", 0, p.h, 0.001)}
        </>
      ) : (
        <>
          {form === "door" && (
            <>
              <label>
                Wall
                <select required name="wall">
                  {p.walls.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.id} · {w.a.join(", ")} → {w.b.join(", ")}
                    </option>
                  ))}
                </select>
              </label>
              {field("offset", "Centre (mm)")}
            </>
          )}
          {field(
            "width",
            form === "measure" ? "Measured width (mm)" : "Width (mm)",
            form === "chair" ? 300 : 1,
            form === "chair" ? 1500 : 100000,
          )}
          {form === "chair" && field("length", "Length (mm)", 300, 2200)}
        </>
      )}
      <button type="submit" className="primary">
        Preview change
      </button>
    </form>
  );
}

export default function Panel(props: Props) {
  const { context: c } = props;
  const [text, type] = useState(""),
    [online, opt] = useState(false),
    [busy, wait] = useState(false);
  const [lines, log] = useState<Line[]>([]);
  const [card, offer] = useState<Session>();
  const [report, print] = useState<Result["report"]>();
  const [applied, remember] = useState<{
    signature: string;
    comparison: Comparison;
  }>();
  const bottom = useRef<HTMLDivElement>(null);
  const latest = useRef(props),
    controller = useRef<AbortController | null>(null),
    active = useRef<Run | null>(null),
    timer = useRef<number>(0);
  const input = useRef<HTMLInputElement>(null);
  const previous = useRef<Intent | undefined>(undefined);
  const cursor = useRef({ plan: c.plan, index: 0 });
  useLayoutEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    input.current?.focus();
    return () => {
      controller.current?.abort();
      active.current?.cancel();
      clearInterval(timer.current);
    };
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [lines, card, busy]);
  function say(message: string) {
    clearInterval(timer.current);
    const words = message.split(/(?<=\s)/);
    const part = Math.max(3, Math.ceil(words.length / 16));
    let count = part;
    log((xs) => [...xs.slice(-19), { text: words.slice(0, count).join("") }]);
    if (count < words.length)
      timer.current = window.setInterval(() => {
        count += part;
        log((xs) => [
          ...xs.slice(0, -1),
          { text: words.slice(0, count).join("") },
        ]);
        if (count >= words.length) clearInterval(timer.current);
      }, 28);
  }
  function cancel() {
    controller.current?.abort();
    active.current?.cancel();
    offer(undefined);
    wait(false);
    say("Cancelled. No changes were made.");
  }
  function stale(project: Project) {
    if (same(live(latest.current), project)) return false;
    active.current?.cancel();
    offer(undefined);
    say("The plan or scenario changed. Please request a fresh preview.");
    return true;
  }
  async function ask(message: string, explicit?: Command) {
    if (busy || !message.trim()) return;
    clearInterval(timer.current);
    controller.current?.abort();
    active.current?.cancel();
    offer(undefined);
    type("");
    wait(true);
    const project = { ...live(props) },
      ctl = new AbortController();
    controller.current = ctl;
    log((xs) => [...xs.slice(-18), { text: message, user: true }]);
    try {
      let cmd = explicit ?? interpretLocal(message, project);
      let guidance = "";
      if (
        !explicit &&
        online &&
        providerEnabled &&
        cmd.tool === "get_current_project" &&
        cmd.topic !== "greeting"
      ) {
        const hint = await interpret(
          message,
          {
            stage: stage(project),
            rooms: project.plan.rooms.length,
            doors: project.plan.doors.length,
            scale: project.plan.scale,
            selected: !!(project.room || project.door),
            previous: previous.current,
          },
          AbortSignal.any([ctl.signal, AbortSignal.timeout(11000)]),
        );
        cmd = interpretLocal(message, project, hint?.intent);
        if (hint?.guidance && cmd.tool === hint.intent) {
          guidance = guidanceNames[hint.guidance][1] + " ";
          if (hint.guidance === "calibrate") cmd.topic = "scale";
          if (hint.guidance === "import_plan") cmd.topic = "import";
        }
      }
      if (ctl.signal.aborted || stale(project)) return;
      if (
        cmd.tool === "get_correction_suggestions" &&
        props.reviewDraft &&
        project.scenario === "Current"
      ) {
        project.issues = props.reviewDraft(project.plan);
        if (cursor.current.plan !== project.plan)
          cursor.current = { plan: project.plan, index: 0 };
        if (/correction|suggestion|review|missing/i.test(message))
          cmd.reviewIndex = cursor.current.index;
      }
      const run = guideRun(project, cmd);
      active.current = run;
      const state = await run.start();
      if (ctl.signal.aborted || stale(project)) return;
      const reply = state.data.reply;
      if (!reply || !["complete", "paused"].includes(state.status)) {
        say(state.message || "Check the selected element.");
        return;
      }
      if (
        (reply.plan || reply.chair || reply.form) &&
        project.scenario !== "Current"
      ) {
        say("Return to the current plan in 2D before editing a comparison.");
        return;
      }
      if (state.status === "paused" || reply.form)
        offer({ project, command: cmd, reply, run });
      previous.current = isIntent(cmd.tool) ? cmd.tool : undefined;
      if (reply.report) {
        const view = props.view();
        if (view) view.report();
        else print(reply.report);
      } else if (reply.simulate) props.run(reply.room);
      else if (reply.room || reply.door || reply.wall || reply.point)
        props.focus({
          room: reply.room,
          door: reply.door,
          wall: reply.wall,
          point: reply.point,
        });
      if (reply.point) cursor.current.index = (cmd.reviewIndex ?? 0) + 1;
      if (state.status === "paused") {
        log((xs) => [...xs, { text: reply.text }]);
      } else say(guidance + reply.text);
    } catch {
      if (!ctl.signal.aborted)
        say("That request could not be completed. Try the local checks again.");
    } finally {
      if (!ctl.signal.aborted) wait(false);
    }
  }
  async function approve(s: Session) {
    if (busy || stale(s.project) || s.run.state.status !== "paused") return;
    wait(true);
    try {
      const state = await s.run.resume("approve");
      if (
        active.current !== s.run ||
        state.status === "cancelled" ||
        stale(s.project)
      )
        return;
      offer(undefined);
      if (state.status !== "complete") {
        say(state.message);
        return;
      }
      const reply = state.data.reply!;
      const ui = latest.current;
      if (reply.chair) ui.size(reply.chair);
      else if (s.command.tool === "undo_change") ui.undo();
      else if (!reply.plan || !ui.update(reply.plan)) {
        say("The editor rejected that change.");
        return;
      }
      const f = reply.fix;
      if (f?.proposal && f.nav && f.findings && f.fix) {
        remember({
          signature: JSON.stringify([reply.plan, c.chair, c.limits]),
          comparison: {
            door: f.fix.door,
            originalWidth: f.plan.doors.find((d) => d.id === f.fix!.door)!
              .width,
            proposedWidth: f.fix.width,
            before: f.nav,
            after: f.proposal.nav,
            originalFindings: f.findings,
            proposedFindings: f.proposal.findings,
            verified: true,
            applied: true,
          },
        });
      }
      say(
        s.command.tool === "undo_change"
          ? "Restored the previous plan."
          : reply.chair
            ? "Wheelchair updated. Run the routes again."
            : reply.fix
              ? "Applied the verified proposal. Its width remains an estimate."
              : "Saved. You can undo this edit.",
      );
    } finally {
      wait(false);
    }
  }
  const comparison =
    applied?.signature === JSON.stringify([c.plan, c.chair, c.limits])
      ? applied.comparison
      : undefined;
  const phase = stage(c);
  const actions = !c.plan.walls.length
    ? ["Import plan", "Correction studio"]
    : phase === "Calibrate scale"
      ? ["Calibrate scale", "Correction studio"]
      : phase === "Confirm measurements"
        ? ["What should I do next?", "Confirm width", "Check access"]
        : [
            "What should I do next?",
            "Run simulation",
            "Check accessibility",
            "Preview AutoFix",
            "Generate my report",
          ];
  if (c.source && c.plan.walls.length) {
    actions.unshift("Next correction");
    if (!actions.includes("Correction studio"))
      actions.push("Correction studio");
  }
  return (
    <section
      className="copilot"
      aria-label="Copilot"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          if (busy || card) cancel();
          else props.close();
        }
      }}
    >
      <div className="cpHeader">
        <Sparkles size={18} />
        <strong>Copilot</strong>
        <button aria-label="Close Copilot" onClick={props.close}>
          <X />
        </button>
      </div>
      <div className="cpContext">
        {phase} · {c.source ?? (c.fixture ? "Sample home" : "Imported plan")}
        <br />
        {mm(c.chair.width)} × {mm(c.chair.length)} mm chair ·{" "}
        {c.plan.rooms.length} rooms
      </div>
      <div
        className="cpThread"
        role="region"
        aria-label="Copilot conversation"
        tabIndex={0}
      >
        <p>
          Hi! Welcome to AccessTwin Home. Ask me about a room, wheelchair routes
          or doorway clearance. I’ll ask before changing your plan.
        </p>
        <div role="log" aria-live="polite">
          {lines.map((line, i) =>
            card && !card.reply.form && i === lines.length - 1 ? null : (
              <p key={i} className={line.user ? "cpYou" : ""}>
                {line.text}
              </p>
            ),
          )}
        </div>
        {busy && (
          <div role="status">
            <LoaderCircle size={16} /> Checking…
          </div>
        )}
        {card?.reply.form && (
          <Fields
            card={card}
            preview={(cmd) => {
              if (!stale(card.project)) void ask("Preview change", cmd);
            }}
          />
        )}
        {card && !card.reply.form && (
          <div className="cpCard">
            <strong>Review change</strong>
            {card.reply.text}
            <button
              className="primary"
              disabled={busy}
              onClick={() => approve(card)}
            >
              <Check />
              Approve change
            </button>
          </div>
        )}
        {(busy || card) && (
          <button className="cpCancel" onClick={cancel}>
            Cancel
          </button>
        )}
        <div ref={bottom} />
      </div>
      {!busy && !card && (
        <div className="cpChoices">
          {actions.map((a) => (
            <button
              key={a}
              onClick={() =>
                a === "Import plan"
                  ? props.action("import")
                  : a === "Correction studio"
                    ? props.action("studio")
                    : a === "Calibrate scale"
                      ? props.action("scale")
                      : ask(a)
              }
            >
              {a}
            </button>
          ))}
        </div>
      )}
      {providerEnabled && (
        <label className="cpOpt">
          <input
            type="checkbox"
            checked={online}
            onChange={(e) => opt(e.target.checked)}
          />{" "}
          Allow sending unmatched questions and basic counts to the AI provider.
          No images.
        </label>
      )}
      <form
        className="cpCompose"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text.trim());
        }}
      >
        <input
          ref={input}
          aria-label="Ask Copilot"
          maxLength={400}
          value={text}
          onChange={(e) => type(e.target.value)}
          placeholder="Ask about this plan…"
        />
        <button
          className="primary"
          disabled={busy || !text.trim()}
          aria-label="Send"
        >
          <ArrowUp />
        </button>
      </form>
      <small>
        {online ? "Optional AI routing" : "Local guidance"} · Verify dimensions
        on site
      </small>
      {report && (
        <AccessibilityAssessment
          plan={c.plan}
          fixture={c.fixture}
          chair={c.chair}
          limits={c.limits}
          findings={report.findings}
          routes={report.routes}
          comparison={comparison}
          scenario={comparison ? "Proposed scenario" : "Current scenario"}
          close={() => print(undefined)}
        />
      )}
    </section>
  );
}
