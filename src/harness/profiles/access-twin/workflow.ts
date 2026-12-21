import { createRun } from "../../core/orchestrator";
import { standard } from "../../../navigation";
import { defaults } from "../../../access";
import { budget, type Profile, type Data } from "./policies";
import { adapters, type Source } from "./tools";
import { gates } from "./gates";

export function workflow(source: Source = {}): Profile {
  return {
    budget: {
      ...budget,
      maxActiveMs: source.maxActiveMs ?? budget.maxActiveMs,
    },
    tools: adapters(source),
    gates: source.provider?.managed
      ? {
          ...gates,
          extraction: ({ extractionError }) =>
            extractionError
              ? { action: "pause", message: extractionError }
              : undefined,
        }
      : gates,
    completion: ({ generated, findings, nav, fix, proposal }) =>
      !generated ||
      !findings?.length ||
      !(fix ? proposal?.nav : nav)?.routes.size
        ? "Required geometry, checks or routes are missing."
        : undefined,
    steps: [
      { tool: "IMPORT" },
      { tool: "EXTRACT", gates: ["extraction"] },
      { tool: "VALIDATE", gates: ["geometry"] },
      { tool: "CORRECT", gates: ["correction"] },
      { tool: "CONFIRM", gates: ["measurements"] },
      { tool: "GENERATE" },
      { tool: "SIMULATE", gates: ["simulation"] },
      { tool: "ANALYZE" },
      { tool: "AUTOFIX", when: (data) => !!data.fix },
      { tool: "VERIFY", gates: ["verification"] },
    ],
  };
}
export type Input = Pick<
  Data,
  "plan" | "fixture" | "image" | "fix" | "confirmed"
> &
  Partial<Pick<Data, "chair" | "limits">>;
export function accessRun(input: Input, source: Source = {}) {
  const initial: Data = structuredClone({
    chair: standard,
    limits: defaults,
    ...input,
  });
  return createRun(workflow(source), initial);
}
export type Run = ReturnType<typeof accessRun>;
