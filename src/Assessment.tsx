import { useState } from "react";
import { createPortal } from "react-dom";
import type { Plan } from "./model";
import type { Chair, routeMap } from "./navigation";
import { audit, mm, kinds, type Limits } from "./access";

type Findings = ReturnType<typeof audit>;
type Routes = ReturnType<typeof routeMap>;

function checks(plan: Plan, fixture: boolean, findings: Findings) {
  const calibrated =
    plan.scale === "user-confirmed" || (fixture && plan.scale === "calculated");
  const row = (kind: keyof Limits, label: string) => {
    const all = findings.filter((f) => f.kind === kind);
    const known = all.filter((f) => f.status !== "MEASURE").length;
    return {
      label,
      done: all.length > 0 && known === all.length,
      detail: all.length ? `${known} of ${all.length} recorded` : "None marked",
    };
  };
  return [
    {
      label: "Scale",
      done: calibrated,
      detail: calibrated
        ? fixture
          ? "Sample or calibrated scale"
          : "Calibrated"
        : "Calibrate a known distance in 2D",
    },
    {
      label: "Walls and building outline",
      done: !!plan.walls.length && (fixture || !!plan.boundary),
      detail:
        plan.walls.length && (fixture || plan.boundary)
          ? "Modeled"
          : "Trace walls and exterior outline in 2D",
    },
    {
      label: "Entrance and destinations",
      done:
        plan.doors.some((door) => door.id === plan.entrance) &&
        !!plan.rooms.length,
      detail:
        plan.doors.some((door) => door.id === plan.entrance) &&
        plan.rooms.length
          ? "Marked"
          : "Mark entrance and rooms in 2D",
    },
    row("door", "Door clear widths"),
    row("corridor", "Corridor clear widths"),
    row("turn", "Turning clearances"),
  ];
}

export function MeasurementChecklist({
  plan,
  fixture,
  findings,
}: {
  plan: Plan;
  fixture: boolean;
  findings: Findings;
}) {
  const items = checks(plan, fixture, findings);
  return (
    <section
      className="measurementChecklist"
      aria-label="Measurement checklist"
    >
      <h3>Measurement checklist</h3>
      <p className="meta">
        {fixture
          ? "Example dimensions and recorded measurements."
          : "Record clearances after checking them on site."}{" "}
        {items.filter((item) => item.done).length} of {items.length} steps
        ready.
      </p>
      <ul>
        {items.map((item) => (
          <li key={item.label}>
            <span className={item.done ? "readyCheck" : "pendingCheck"}>
              {item.done ? "Ready" : "Check"}
            </span>
            <div>
              <strong>{item.label}</strong>
              <small>{item.detail}</small>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type Comparison = {
  door: string;
  originalWidth: number;
  proposedWidth: number;
  before: Routes;
  after: Routes;
  originalFindings: Findings;
  proposedFindings: Findings;
  verified: boolean;
  applied: boolean;
};

function totals(findings: Findings) {
  return ["PASS", "FAIL", "MEASURE"]
    .map(
      (status) =>
        `${findings.filter((f) => f.status === status).length} ${status}`,
    )
    .join(" · ");
}

function Reachability({
  rooms,
  routes,
}: {
  rooms: Plan["rooms"];
  routes: Routes;
}) {
  return (
    <>
      <h3>Modeled route reachability</h3>
      <p>
        {routes.routes.size} of {rooms.length} rooms reachable. {routes.reason}
      </p>
      <table>
        <thead>
          <tr>
            <th>Destination</th>
            <th>Modeled route</th>
          </tr>
        </thead>
        <tbody>
          {rooms.map((room) => (
            <tr key={room.id}>
              <td>{room.name}</td>
              <td>
                {routes.routes.has(room.id) ? "Reachable" : "No route found"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function AccessibilityAssessment({
  plan,
  fixture,
  chair,
  limits,
  findings,
  routes,
  comparison,
  scenario,
  close,
}: {
  plan: Plan;
  fixture: boolean;
  chair: Chair;
  limits: Limits;
  findings: Findings;
  routes: Routes;
  comparison?: Comparison;
  scenario: string;
  close: () => void;
}) {
  const [date] = useState(() => new Date().toLocaleDateString());
  return createPortal(
    <dialog
      className="assessmentReport"
      aria-label="Accessibility assessment"
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
    >
      <div className="assessmentActions">
        <button onClick={close}>Close</button>
        <button className="primary" onClick={() => window.print()}>
          Print / save PDF
        </button>
      </div>
      <h1>AccessTwin Home · Accessibility assessment</h1>
      <p>
        <strong>{plan.name}</strong> · {scenario} ·{" "}
        {date}
      </p>
      <p>
        Wheelchair {mm(chair.width)} mm wide × {mm(chair.length)} mm long.
        Planning targets are {mm(limits.door)} mm doors, {mm(limits.corridor)}{" "}
        mm corridors and {mm(limits.turn)} mm turning circles.
      </p>
      <p>
        {fixture
          ? "This plan is a sample home. Fixture clearances refer only to the example. "
          : ""}
        PASS and FAIL refer to the selected planning thresholds for recorded
        values. MEASURE requires on-site verification. Modeled routes may use
        estimated dimensions. This assessment is a planning aid and cannot
        certify accessibility compliance or structural safety.
      </p>
      <MeasurementChecklist plan={plan} fixture={fixture} findings={findings} />
      <h3>Clearance findings</h3>
      <p>{totals(findings)}</p>
      <table>
        <thead>
          <tr>
            <th>Location</th>
            <th>Value / target (mm)</th>
            <th>Source</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {findings.map((finding) => (
            <tr key={finding.id + finding.kind}>
              <td>
                {kinds[finding.kind]} · {finding.name}
                <br />
                <small>{finding.instruction}</small>
              </td>
              <td>
                {finding.value === undefined ? "Unknown" : mm(finding.value)} /{" "}
                {mm(finding.limit)}
              </td>
              <td>{finding.source}</td>
              <td>{finding.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Reachability rooms={plan.rooms} routes={routes} />
      {comparison && (
        <>
          <h3>AutoFix comparison</h3>
          <p>
            Door {comparison.door} ·{" "}
            {comparison.applied ? "Applied to scenario" : "Draft proposal"} ·{" "}
            {comparison.verified
              ? "Modeled comparison verified"
              : "Modeled comparison unverified"}
            . Proposed dimensions need on-site confirmation.
          </p>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Original</th>
                <th>Proposed</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Opening</td>
                <td>{mm(comparison.originalWidth)} mm</td>
                <td>{mm(comparison.proposedWidth)} mm (estimate)</td>
              </tr>
              <tr>
                <td>Rooms reachable</td>
                <td>
                  {comparison.before.routes.size} / {plan.rooms.length}
                </td>
                <td>
                  {comparison.after.routes.size} / {plan.rooms.length}
                </td>
              </tr>
              <tr>
                <td>Clearances</td>
                <td>{totals(comparison.originalFindings)}</td>
                <td>{totals(comparison.proposedFindings)}</td>
              </tr>
              {plan.rooms.map((room) => (
                <tr key={room.id}>
                  <td>{room.name}</td>
                  <td>
                    {comparison.before.routes.has(room.id)
                      ? "Reachable"
                      : "No route found"}
                  </td>
                  <td>
                    {comparison.after.routes.has(room.id)
                      ? "Reachable"
                      : "No route found"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </dialog>,
    document.body,
  );
}
