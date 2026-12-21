import { expect, it, vi } from "vitest";
import { classifyIntent, copilotConfig } from "./copilot-server";

const env = {
  ENABLE_EXTERNAL_COPILOT: "yes",
  COPILOT_PROVIDER: "openai",
  COPILOT_API_KEY: "mock-private-key",
  COPILOT_MODEL: "mock-model",
  COPILOT_INPUT_USD_PER_MILLION: "0.1",
  COPILOT_OUTPUT_USD_PER_MILLION: "0.2",
  COPILOT_MAX_USD: "0.01",
};
const input = {
  text: "Check this project's accessibility.",
  context: {
    stage: "review",
    rooms: 2,
    doors: 3,
    scale: "unknown",
    selected: false,
  },
};
const signal = new AbortController().signal;
const config = () => copilotConfig(env)!;
const response = (content: unknown) =>
  Response.json({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(content) } },
    ],
    usage: { prompt_tokens: 50, completion_tokens: 16 },
  });

it("requires explicit opt-in, provider, credentials, model and bounded pricing", () => {
  expect(copilotConfig({})).toBeUndefined();
  for (const name of Object.keys(env))
    expect(copilotConfig({ ...env, [name]: undefined })).toBeUndefined();
  expect(copilotConfig({ ...env, COPILOT_MAX_USD: "1" })).toBeUndefined();
  expect(config()).toBeDefined();
});

it("uses the shared metered provider with only approved text and coarse context", async () => {
  const settings = config();
  let calls = 0;
  const result = await classifyIntent(
    settings,
    input,
    signal,
    async (url, options) => {
      calls++;
      expect(String(url)).toBe("https://api.openai.com/v1/chat/completions");
      expect(String(url)).not.toContain(env.COPILOT_API_KEY);
      const payload = JSON.parse(String(options?.body));
      expect(payload.messages[0].content).toHaveLength(1);
      expect(payload.messages[0].content[0].text).toContain(
        JSON.stringify(input),
      );
      expect(payload.max_completion_tokens).toBe(128);
      return response({ intent: "check_accessibility" });
    },
  );
  expect(result).toBe("check_accessibility");
  expect(calls).toBe(1);
  expect(settings.usage.snapshot()).toMatchObject({
    calls: 1,
    tokens: 66,
    unknown: 0,
  });
});

it("drops unsupported intents and responses with extra generated fields", async () => {
  for (const result of [
    { intent: "delete_room" },
    { intent: "get_current_project", text: "generated free text" },
    { intent: null },
  ]) {
    await expect(
      classifyIntent(config(), input, signal, async () => response(result)),
    ).resolves.toBeNull();
  }
});

it("rejects unexpected project details and blocks calls after budget exhaustion or abort", async () => {
  const send = vi.fn(async () => response({ intent: "get_current_project" }));
  const settings = config();
  await expect(
    classifyIntent(
      settings,
      { ...input, context: { ...input.context, plan: {} } },
      signal,
      send,
    ),
  ).rejects.toThrow();
  await expect(
    classifyIntent(settings, input, AbortSignal.abort(), send),
  ).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  for (let i = 0; i < 8; i++)
    await classifyIntent(settings, input, signal, send);
  await expect(classifyIntent(settings, input, signal, send)).rejects.toThrow(
    "budget exhausted",
  );
  expect(send).toHaveBeenCalledTimes(8);
});

it("restricts Vertex to validated text-only pairs with no model-supplied edits or measurements", async () => {
  const settings = copilotConfig({
    ENABLE_EXTERNAL_COPILOT: "yes",
    COPILOT_PROVIDER: "vertex",
    GOOGLE_APPLICATION_CREDENTIALS: "mock-only",
  })!;
  if (!settings.vertex) throw Error("Missing session");
  settings.vertex = async () => ({
    provider: "gemini",
    model: "gemini-3.1-flash-lite",
    vertexProject: "mock-project",
    key: "test-only",
  });
  for (const [value, expected] of [
    [
      { intent: "check_accessibility", guidance: "checks" },
      "check_accessibility",
    ],
    [{ intent: "check_accessibility", guidance: "document" }, null],
    [{ intent: "apply_autofix", guidance: "proposal" }, null],
    [{ intent: "check_accessibility", guidance: "checks", width: 5 }, null],
  ] as const) {
    const result = await classifyIntent(
      settings,
      input,
      signal,
      async (url, options) => {
        expect(String(url)).toBe(
          "https://aiplatform.googleapis.com/v1/projects/mock-project/locations/global/publishers/google/models/gemini-3.1-flash-lite:generateContent",
        );
        expect(new Headers(options?.headers).get("authorization")).toBe(
          "Bearer test-only",
        );
        const body = JSON.parse(String(options?.body));
        expect(body.contents[0].parts).toEqual([{ text: expect.any(String) }]);
        expect(body.generationConfig.maxOutputTokens).toBe(128);
        return Response.json({
          usageMetadata: { promptTokenCount: 450, totalTokenCount: 470 },
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify(value) }] },
            },
          ],
        });
      },
    );
    expect(result).toBe(expected);
  }
  expect(settings.usage.snapshot().usd).toBeCloseTo(
    (4 * (450 * 0.25 + 20 * 1.5)) / 1e6,
    10,
  );
  await expect(
    classifyIntent(
      settings,
      { ...input, text: "data:image/png;base64,AAA" },
      signal,
    ),
  ).rejects.toThrow();
  expect(settings.usage.snapshot().calls).toBe(4);
});
