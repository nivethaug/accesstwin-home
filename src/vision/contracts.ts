export type Job = {
  prompt: string;
  images: string[];
  effort: "standard" | "low";
};
export type PublicVision = {
  label: string;
  corrections: number;
  maxUsd: number;
  maxMs: number;
};
export type Meter = {
  latencyMs: number;
  usd: number | null;
  tokens: number | null;
};
