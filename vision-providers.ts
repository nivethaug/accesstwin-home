import { z } from "zod";
import type { Usage } from "./src/harness/core/usage.ts";
import { retryAfter, RetryableError } from "./src/harness/core/recovery.ts";
import type { Job } from "./src/vision/contracts.ts";
export type Provider = "openai" | "gemini" | "claude";
export type Connection = {
  provider: Provider;
  key: string;
  model: string;
  endpoint?: string;
  reasoning?: boolean;
  vertexProject?: string;
  responseSchema?: Record<string, unknown>;
};
const count = z.number().int().nonnegative();
const usageSchema = z.object({ input: count, output: count });
export async function invoke(
  c: Connection,
  job: Job,
  maxTokens: number,
  signal: AbortSignal,
  account: (u: Usage) => void,
  send: typeof fetch = fetch,
) {
  const { model, key, provider } = c;
  if (!key || !model || !/^[-\w.:/]+$/.test(model))
    throw Error("Missing or invalid model configuration");
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  const data = job.images.map((url) => url.split(",")[1]);
  const effort = job.effort === "low" ? "low" : "medium";
  let url: string, body: unknown;
  if (provider === "gemini") {
    url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent";
    if (c.vertexProject) {
      if (
        !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(c.vertexProject) ||
        !/^[a-z0-9.-]+$/.test(model)
      )
        throw Error("Invalid Vertex configuration");
      url =
        "https://aiplatform.googleapis.com/v1/projects/" +
        c.vertexProject +
        "/locations/global/publishers/google/models/" +
        model +
        ":generateContent";
      headers.authorization = "Bearer " + key;
    } else headers["x-goog-api-key"] = key;
    body = {
      contents: [
        {
          role: "user",
          parts: [
            ...data.map((data) => ({
              inlineData: { mimeType: "image/png", data },
            })),
            { text: job.prompt },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: maxTokens,
        ...(c.responseSchema ? { responseSchema: c.responseSchema } : {}),
        ...(c.vertexProject
          ? { thinkingConfig: { thinkingLevel: "MINIMAL" } }
          : {}),
        ...(c.reasoning
          ? { thinkingConfig: { thinkingLevel: effort.toUpperCase() } }
          : {}),
      },
    };
  } else if (provider === "claude") {
    url = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model,
      max_tokens: maxTokens,
      messages: [
        {
          role: "user",
          content: [
            ...data.map((data) => ({
              type: "image",
              source: { type: "base64", media_type: "image/png", data },
            })),
            { type: "text", text: job.prompt },
          ],
        },
      ],
      ...(c.reasoning ? { output_config: { effort } } : {}),
    };
  } else {
    url = c.endpoint ?? "https://api.openai.com/v1/chat/completions";
    const target = new URL(url);
    if (target.protocol !== "https:" || target.username || target.password)
      throw Error("HTTPS endpoint required");
    headers.authorization = "Bearer " + key;
    body = {
      model,
      max_completion_tokens: maxTokens,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: job.prompt },
            ...job.images.map((url) => ({
              type: "image_url",
              image_url: { url },
            })),
          ],
        },
      ],
      ...(c.reasoning ? { reasoning_effort: effort } : {}),
    };
  }
  const response = await send(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  });
  if (response.status === 429 || [502, 503, 504].includes(response.status))
    throw new RetryableError(
      "Transient provider failure",
      retryAfter(response.headers.get("retry-after")),
    );
  if (!response.ok) throw Error("Vision provider HTTP " + response.status);
  const raw = await response.text();
  if (raw.length > 1000000) throw Error("Oversized response");
  const result = JSON.parse(raw);
  const u = result.usageMetadata ?? result.usage;
  const usage =
    provider === "gemini"
      ? {
          input: u?.promptTokenCount,
          output: u?.totalTokenCount - u?.promptTokenCount,
        }
      : provider === "claude"
        ? { input: u?.input_tokens, output: u?.output_tokens }
        : { input: u?.prompt_tokens, output: u?.completion_tokens };
  account(usageSchema.parse(usage));
  let text: unknown;
  if (provider === "gemini") {
    const candidate = result.candidates?.[0];
    if (candidate?.finishReason !== "STOP")
      throw Error("Incomplete generation");
    text = candidate.content.parts
      .filter((p: { thought?: boolean }) => !p.thought)
      .map((p: { text: string }) => p.text)
      .join("");
  } else if (provider === "claude") {
    if (result.stop_reason !== "end_turn") throw Error("Incomplete generation");
    text = result.content
      .filter((p: { type: string }) => p.type === "text")
      .map((p: { text: string }) => p.text)
      .join("");
  } else {
    const choice = result.choices?.[0];
    if (choice?.finish_reason !== "stop" || choice.message?.refusal)
      throw Error("Incomplete generation");
    text = choice.message.content;
  }
  if (typeof text !== "string") throw Error("Missing JSON");
  return JSON.parse(
    text
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, "")
      .replace(/\s*\x60{3}$/, ""),
  );
}
