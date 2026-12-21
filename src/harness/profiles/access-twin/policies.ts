import type { Plan } from "../../../model";
import type { Chair, routeMap } from "../../../navigation";
import type { Limits, audit } from "../../../access";
import type { Workflow } from "../../core/types";
export type Stage =
  | "IMPORT"
  | "EXTRACT"
  | "VALIDATE"
  | "CORRECT"
  | "CONFIRM"
  | "GENERATE"
  | "SIMULATE"
  | "ANALYZE"
  | "AUTOFIX"
  | "VERIFY";
export type Decision =
  { kind: "confirm" | "manual" | "retry" } | { kind: "correct"; plan: Plan };
export type Fix = { door: string; width: number };
export type Navigation = ReturnType<typeof routeMap>;
export type Findings = ReturnType<typeof audit>;
export type Proposal = {
  plan: Plan;
  nav: Navigation;
  findings: Findings;
  gained: string[];
};
export type Data = {
  plan: Plan;
  fixture: boolean;
  chair: Chair;
  limits: Limits;
  image?: string;
  extractionError?: string;
  fix?: Fix;
  confirmed?: boolean;
  original?: string;
  generated?: ReturnType<typeof import("../../../model").pieces>;
  nav?: Navigation;
  findings?: Findings;
  proposal?: Proposal;
};
export type Profile = Workflow<
  Data,
  Stage,
  | "extraction"
  | "geometry"
  | "correction"
  | "measurements"
  | "simulation"
  | "verification",
  Decision
>;
export const budget = { maxAttempts: 24, maxRetries: 2, maxActiveMs: 30000 };
