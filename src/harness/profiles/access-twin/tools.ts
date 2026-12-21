import { draft } from "../../../extract";
import { load } from "../../../upload";
import { pieces, validate, type Plan } from "../../../model";
import { audit, widen } from "../../../access";
import { routeMap } from "../../../navigation";
import type { Profile, Data, Fix, Proposal } from "./policies";
import { geometryError } from "./geometry";

export interface ExtractionProvider {
  managed?: boolean;
  extract(
    input: { image: string; plan: Plan },
    signal: AbortSignal,
  ): Promise<Plan>;
}
export const localDetector: ExtractionProvider = {
  extract: ({ image, plan }) => draft(image, plan),
};
export type Source = {
  maxActiveMs?: number;
  file?: File;
  provider?: ExtractionProvider;
};
export function propose(
  data: Pick<Data, "plan" | "chair" | "limits" | "fixture">,
  fix: Fix,
  before: NonNullable<Data["nav"]>,
): Proposal {
  const plan = widen(data.plan, fix.door, fix.width);
  const nav = routeMap(plan, data.chair, !data.fixture);
  const findings = audit(plan, data.limits, data.fixture);
  return {
    plan,
    nav,
    findings,
    gained: [...nav.routes.keys()].filter((id) => !before.routes.has(id)),
  };
}
export function adapters({ file, provider }: Source): Profile["tools"] {
  return {
    IMPORT: async ({ plan }) => {
      if (!file) return { plan: structuredClone(plan) };
      const item = await load(file);
      return {
        plan: item.plan,
        image: item.url,
        fixture: false,
        confirmed: false,
      };
    },
    EXTRACT: async ({ plan, image }, { answer, signal }) => {
      if (!provider || answer?.kind === "manual")
        return { extractionError: undefined };
      try {
        if (!image) throw Error("Image required.");
        const raw = await provider.extract(
          { image, plan: structuredClone(plan) },
          signal,
        );
        signal.throwIfAborted();
        // Providers cannot grant trust, change calibration, or introduce verified obstacles.
        if (
          raw.version !== plan.version ||
          raw.w !== plan.w ||
          raw.h !== plan.h ||
          raw.units !== plan.units
        )
          throw Error("Inconsistent coordinates.");
        const candidate = validate.parse({
          ...plan,
          walls: raw.walls,
          doors: raw.doors.map((d) => ({ ...d, source: "estimated" })),
          rooms: raw.rooms.map(({ name, id, polygon, corridor }) => ({
            name,
            id,
            polygon,
            corridor,
          })),
        });
        if (!candidate.walls.length || geometryError(candidate))
          throw Error("Invalid draft.");
        return {
          plan: candidate,
          fixture: false,
          confirmed: false,
          extractionError: undefined,
        };
      } catch {
        signal.throwIfAborted();
        return {
          extractionError: provider.managed
            ? "Vision stopped. Retry or trace manually."
            : "No usable draft. Retry detection or trace manually.",
        };
      }
    },
    VALIDATE: () => ({}),
    CORRECT: (_, { answer }) =>
      answer?.kind === "correct"
        ? { plan: structuredClone(answer.plan), confirmed: false }
        : {},
    CONFIRM: ({ confirmed }, { answer }) => ({
      confirmed: confirmed || answer?.kind === "confirm",
    }),
    GENERATE: ({ plan }) => ({
      generated: pieces(plan),
      original: JSON.stringify(plan),
    }),
    SIMULATE: ({ plan, chair, fixture }) => ({
      nav: routeMap(plan, chair, !fixture),
    }),
    ANALYZE: ({ plan, limits, fixture }) => ({
      findings: audit(plan, limits, fixture),
    }),
    AUTOFIX: (data) => ({ proposal: propose(data, data.fix!, data.nav!) }),
    VERIFY: () => ({}),
  };
}
