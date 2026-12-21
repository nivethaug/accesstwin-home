import { useEffect, useState } from "react";
import { load } from "./upload";
import Studio from "./Studio";
import type { Plan } from "./model";

type Trial = { id: string; seconds?: number; edits?: number; choice?: string };
const headers = { "X-Twin-Local": "trial" };
export default function Trials() {
  const [items, setItems] = useState<Trial[]>([]);
  const [active, setActive] = useState<{
    id: string;
    url: string;
    plan: Plan;
  }>();
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void fetch("/api/trial/list", { headers })
      .then((r) => r.json())
      .then(setItems)
      .catch(() => warn("Open using the local development link."));
  }, []);
  async function start(id: string) {
    setBusy(true);
    warn("");
    try {
      const r = await fetch("/api/trial/" + id, { headers });
      if (!r.ok) throw Error();
      const data = await load(
        new File([await r.blob()], id + ".png", { type: "image/png" }),
      );
      setActive({ id, ...data });
    } catch {
      warn("Source unavailable. Check the local trial folder.");
    } finally {
      setBusy(false);
    }
  }
  async function save(
    plan: Plan,
    seconds: number,
    edits: number,
    choice: string,
  ) {
    if (!active || busy) return;
    setBusy(true);
    try {
      const record = { seconds, edits, choice };
      const r = await fetch("/api/trial/" + active.id, {
        method: "POST",
        headers,
        body: JSON.stringify(record),
      });
      if (!r.ok) throw Error();
      setItems(
        items.map((x) => (x.id === active.id ? { ...x, ...record } : x)),
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(plan)], { type: "application/json" }),
      );
      link.download = "corrected-" + active.id + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setActive(undefined);
    } catch {
      alert("Timing was not saved. Check the local server before retrying.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ maxWidth: 760, margin: "6vh auto", padding: 24 }}>
      <div className="eyebrow">ACCESSTWIN HOME · LOCAL STUDY</div>
      <h1 style={{ fontSize: 26, fontWeight: 750, marginBlock: 16 }}>
        Five timed corrections
      </h1>
      <p>
        Choose a draft and match the visible walls, doors and room outlines to
        the source. Leave uncertain openings unchanged and skip physical
        measurements. Finish when the plan is ready for review.
      </p>
      <p style={{ marginBlock: 16 }}>
        The timer starts when the drafts appear. Finish plan saves elapsed time,
        edit count and detector choice locally and downloads your corrected
        geometry. Take breaks between plans.
      </p>
      {items.map((t, i) => (
        <section
          key={t.id}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 10,
          }}
        >
          <b>
            Plan {i + 1} · {t.id}
          </b>
          {t.seconds ? (
            <span>
              {t.seconds.toFixed(1)} s · {t.edits} edits · {t.choice}
            </span>
          ) : (
            <button
              className="primary"
              disabled={busy}
              onClick={() => start(t.id)}
            >
              Start plan {i + 1}
            </button>
          )}
        </section>
      ))}
      {error}
      <p>
        Source · CubiCasa5K, Kalervo et al., via He Zhang’s skv4 conversion.
        Local noncommercial research.
      </p>
      {active && (
        <Studio
          base={active.plan}
          image={active.url}
          unet
          trial={"Timed trial · " + active.id}
          close={() => setActive(undefined)}
          apply={save}
        />
      )}
    </div>
  );
}
