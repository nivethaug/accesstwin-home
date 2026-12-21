import type { Plugin } from "vite";
import { validate } from "./src/model.ts";
export function normalizeDraft(value: unknown, w: number, h: number) {
  const parsed = validate.parse({
    ...(value as object),
    version: 1,
    units: "m",
    name: "Vision draft",
    w,
    h,
    scale: "unknown",
  });
  if (!parsed.walls.length) throw Error("Empty plan");
  return {
    ...parsed,
    boundary: undefined,
    entrance: undefined,
    obstacles: undefined,
    rooms: parsed.rooms.map(({ id, name, polygon }) => ({ id, name, polygon })),
    doors: parsed.doors.map((d) => ({ ...d, source: "estimated" as const })),
  };
}

import { z } from "zod";
import { invoke, type Connection } from "./vision-providers.ts";
import { ledger, cost } from "./src/harness/core/usage.ts";
import { RetryableError } from "./src/harness/core/recovery.ts";
import type { PublicVision } from "./src/vision/contracts.ts";

export function visionConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.ENABLE_EXTERNAL_VISION !== "yes") return;
  const provider = z
    .enum(["openai", "gemini", "claude"])
    .parse(env.VISION_PROVIDER ?? "gemini");
  const prefix = provider === "claude" ? "ANTHROPIC" : provider.toUpperCase();
  const key = env[prefix + "_API_KEY"],
    model = env[prefix + "_MODEL"];
  if (!key || !model) return;
  const connection: Connection = {
    provider,
    key,
    model,
    endpoint: provider === "openai" ? env.OPENAI_CHAT_ENDPOINT : undefined,
    reasoning: env.VISION_ADAPT_EFFORT === "yes",
  };
  const number = (k: string, def?: number) =>
    z.coerce
      .number()
      .positive()
      .finite()
      .parse(env["VISION_" + k] ?? def);
  const rates = {
    inputPerMillion: number("INPUT_USD_PER_MILLION"),
    outputPerMillion: number("OUTPUT_USD_PER_MILLION"),
  };
  const maxUsd = number("MAX_USD");
  const maxMs = z.coerce
    .number()
    .int()
    .min(1000)
    .max(300000)
    .parse(env.VISION_MAX_MS ?? 90000);
  const corrections = z.coerce
    .number()
    .int()
    .min(0)
    .max(2)
    .parse(env.VISION_CORRECTIONS ?? 2);
  const usage = ledger(
    {
      calls: number("MAX_CALLS", 3),
      tokens: number("MAX_TOKENS", 122880),
      usd: maxUsd,
    },
    rates,
  );
  const upper = {
    input: number("INPUT_RESERVE", 32768),
    output: number("OUTPUT_LIMIT", 8192),
  };
  const host = connection.endpoint
    ? new URL(connection.endpoint).origin
    : provider;
  const settings: PublicVision = {
    label: host + " / " + model,
    corrections,
    maxUsd,
    maxMs,
  };
  return { public: settings, upper, rates, usage, connection };
}
const request = z
  .object({
    images: z
      .array(
        z.string().regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/),
      )
      .min(1)
      .max(2),
    prompt: z.string().min(1).max(26000),
    effort: z.enum(["standard", "low"]),
  })
  .strict();
export function localVision(config: ReturnType<typeof visionConfig>): Plugin {
  return {
    name: "local-vision",
    configureServer(server) {
      if (!config) return;
      let busy = false;
      server.middlewares.use("/api/draft", async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (
          req.method !== "POST" ||
          req.headers.origin !== "http://" + req.headers.host ||
          !/^127\.0\.0\.1:\d+$/.test(req.headers.host || "") ||
          req.headers["content-type"] !== "application/json" ||
          req.headers["x-twin-approval"] !== "one-call"
        ) {
          res.writeHead(403).end();
          return;
        }
        if (busy) {
          res.writeHead(409).end();
          return;
        }
        busy = true;
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        let started = 0,
          usd: number | null = null,
          tokens: number | null = null;
        try {
          let body = "";
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 10000000) {
              res.writeHead(413).end();
              return;
            }
          }
          const job = request.parse(JSON.parse(body));
          const settle = config.usage.reserve(config.upper);
          const signal = AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(config.public.maxMs),
          ]);
          started = performance.now();
          const value = await invoke(
            config.connection,
            job,
            config.upper.output,
            signal,
            (usage) => {
              settle(usage);
              usd = cost(usage, config.rates);
              tokens = usage.input + usage.output;
            },
          );
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              value,
              usd,
              tokens,
              latencyMs: Math.round(performance.now() - started),
            }),
          );
        } catch (error) {
          const retry = error instanceof RetryableError;
          if (retry && error.retryAfterMs !== undefined)
            res.setHeader(
              "Retry-After",
              String(Math.ceil(error.retryAfterMs / 1000)),
            );
          res
            .writeHead(retry ? 429 : started ? 502 : 422, {
              "content-type": "application/json",
            })
            .end(
              JSON.stringify({
                usd,
                tokens,
                latencyMs: started
                  ? Math.round(performance.now() - started)
                  : 0,
              }),
            );
        } finally {
          busy = false;
        }
      });
    },
  };
}
