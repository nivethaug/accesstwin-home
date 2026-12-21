import { backoff, retryAfter } from "../harness/core/recovery";
import type { Call } from "./pipeline";
import type { Meter, PublicVision } from "./contracts";
import type { ExtractionProvider } from "../harness/profiles/access-twin/tools";
import { runVision } from "./pipeline";
import { overlay, raster } from "./overlay";
export function approvedCall(config: PublicVision, meters: Meter[]): Call {
  const cap = 1 + config.corrections;
  const softDeadline = AbortSignal.timeout(Math.floor(config.maxMs * 0.9));
  let calls = 0;
  return async (job, outer) => {
    const signal = AbortSignal.any([outer, softDeadline]);
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      if (calls >= cap) throw Error("Per-plan call limit reached");
      calls++;
      const metric: Meter = { usd: null, tokens: null, latencyMs: 0 };
      meters.push(metric);
      const started = performance.now();
      const response = await fetch("/api/draft", {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "X-Twin-Approval": "one-call",
        },
        body: JSON.stringify(job),
      }).finally(() => {
        metric.latencyMs = Math.round(performance.now() - started);
      });
      const report = await response.json();
      Object.assign(metric, {
        usd: report.usd ?? null,
        tokens: report.tokens ?? null,
        latencyMs: report.latencyMs || metric.latencyMs,
      });
      if (response.ok) return report.value;
      if (response.status !== 429 || attempt || calls >= cap)
        throw Error("Vision unavailable or budget exhausted");
      await backoff(
        1,
        signal,
        retryAfter(response.headers.get("Retry-After")) ?? 1000,
      );
    }
  };
}
export function visionProvider(
  config: PublicVision,
  onReview: (url: string, details: string) => void,
  onStage: (text: string) => void,
): ExtractionProvider {
  return {
    managed: true,
    async extract(input, signal) {
      if (
        !confirm(
          "Send this plan and correction overlays to " +
            config.label +
            "? Up to " +
            (1 + config.corrections) +
            " paid requests within a configured $" +
            config.maxUsd +
            " session budget.",
        )
      )
        throw Error("Not approved");
      const pixels = await raster(input.image);
      const meters: Meter[] = [];
      const result = await runVision(
        input,
        approvedCall(config, meters),
        signal,
        {
          pixels,
          corrections: config.corrections,
          progress: (p) =>
            onStage(
              p.round
                ? "Correction " + p.round + " · " + p.outcome
                : "Draft checked",
            ),
        },
      );
      signal.throwIfAborted();
      const price = meters.some((m) => m.usd === null)
        ? "Cost unavailable"
        : "Estimated $" +
          meters.reduce((sum, m) => sum + (m.usd ?? 0), 0).toFixed(4);
      onReview(
        overlay(pixels, result.best),
        meters.length +
          " calls · " +
          price +
          " · " +
          result.history.at(-1)?.outcome +
          (result.consolidated
            ? " · Review " +
              result.consolidated +
              " redundant wall segments removed"
            : ""),
      );
      return result.best;
    },
  };
}
