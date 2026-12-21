import type { WorkspaceFlow } from "./useWorkflow";
import "./progress.css";
export function Progress({ flow }: { flow: WorkspaceFlow }) {
  const s = flow.current;
  if (!s) return null;
  const { stage, message, status, data } = s.state;
  const waiting = status === "paused",
    done = status === "complete",
    failed = status === "failed" || status === "cancelled";
  const gained = data.proposal?.gained.length;
  const pending = data.findings?.filter((f) => f.status === "MEASURE").length;
  const result = gained
    ? gained + " new route" + (gained === 1 ? "" : "s")
    : pending
      ? pending + " to measure"
      : "";
  return (
    <div
      className="workflow"
      aria-label="Workflow progress"
      aria-live="polite"
      data-warning={waiting || failed}
    >
      <div>
        <b>{stage[0] + stage.slice(1).toLowerCase()}</b>
        <span>
          {done
            ? "Complete"
            : waiting
              ? "Review"
              : failed
                ? "Stopped"
                : "Processing"}
        </span>
        {done && result && <span>{result}</span>}
        {status === "running" && (
          <button onClick={() => s.run.cancel()}>Cancel</button>
        )}
        {failed && (
          <button onClick={() => flow.launch(s.source, s.commit)}>Retry</button>
        )}
      </div>
      {message && <small>{message}</small>}
      {waiting && stage === "EXTRACT" && (
        <div>
          <button onClick={() => void s.run.resume({ kind: "retry" })}>
            Retry
          </button>
          <button onClick={() => void s.run.resume({ kind: "manual" })}>
            Trace manually
          </button>
        </div>
      )}
      {waiting &&
        stage === "CONFIRM" &&
        (data.plan.scale === "user-confirmed" ||
          (data.fixture && data.plan.scale === "calculated")) && (
          <button onClick={() => void s.run.resume({ kind: "confirm" })}>
            Confirm for preview
          </button>
        )}
    </div>
  );
}
