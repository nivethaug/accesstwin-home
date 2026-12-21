import { expect, it, vi } from "vitest";
import { invoke } from "./vision-providers";
import { visionConfig } from "./vision";
import { RetryableError } from "./src/harness/core/recovery";
const job = {
  images: ["data:image/png;base64,AAA", "data:image/png;base64,BBB"],
  prompt: "extract",
  effort: "low" as const,
};
const signal = new AbortController().signal;
const response = {
  openai: {
    choices: [{ finish_reason: "stop", message: { content: "{}" } }],
    usage: { prompt_tokens: 8, completion_tokens: 4 },
  },
  gemini: {
    candidates: [
      { finishReason: "STOP", content: { parts: [{ text: "{}" }] } },
    ],
    usageMetadata: { promptTokenCount: 8, totalTokenCount: 12 },
  },
  claude: {
    stop_reason: "end_turn",
    content: [{ type: "text", text: "{}" }],
    usage: { input_tokens: 8, output_tokens: 4 },
  },
};
for (const provider of ["openai", "gemini", "claude"] as const) {
  it(
    "serializes two images and meters " + provider + " without a live request",
    async () => {
      const account = vi.fn();
      const reply = await invoke(
        { provider, model: "sample", key: "private" },
        job,
        100,
        signal,
        account,
        async (url, options) => {
          expect(String(url)).not.toContain("private");
          expect(options?.body).toContain("AAA");
          expect(options?.body).toContain("BBB");
          if (provider === "gemini")
            expect(JSON.parse(String(options?.body)).contents[0].role).toBe(
              "user",
            );
          return Response.json(response[provider]);
        },
      );
      expect(reply).toEqual({});
      expect(account).toHaveBeenCalledWith({ input: 8, output: 4 });
    },
  );
}
it("does not accept truncated output or silently retry client errors", async () => {
  const run = (response: Response) =>
    invoke(
      { provider: "openai", key: "test", model: "mock" },
      job,
      100,
      signal,
      () => {},
      async () => response,
    );
  await expect(
    run(
      Response.json({
        usage: { prompt_tokens: 1, completion_tokens: 3 },
        choices: [{ finish_reason: "length", message: { content: "{}" } }],
      }),
    ),
  ).rejects.toThrow("Incomplete");
  await expect(
    run(new Response("", { status: 400 })),
  ).rejects.not.toBeInstanceOf(RetryableError);
  await expect(
    run(new Response("", { status: 429, headers: { "Retry-After": "2" } })),
  ).rejects.toMatchObject({ retryAfterMs: 2000 });
});
it("requires opt-in, credentials and rates, and keeps keys out of public settings", () => {
  const env = {
    ENABLE_EXTERNAL_VISION: "yes",
    GEMINI_API_KEY: "secret",
    GEMINI_MODEL: "example",
  };
  expect(visionConfig({})).toBeUndefined();
  expect(() => visionConfig(env)).toThrow();
  const settings = visionConfig({
    ...env,
    VISION_INPUT_USD_PER_MILLION: "1",
    VISION_OUTPUT_USD_PER_MILLION: "1",
    VISION_MAX_USD: "1",
  });
  expect(JSON.stringify(settings?.public)).not.toContain("secret");
});
