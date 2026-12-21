import { describe, expect, it, vi } from "vitest";
import { createHandler, quotaItems, lifetimeLimit } from "./handler.mjs";

const origin = "https://example.amplify.app";
const validEvent = {
  rawPath: "/api/copilot/intent",
  requestContext: { http: { method: "POST", sourceIp: "203.0.113.2" } },
  headers: {
    origin,
    "x-twin-approval": "copilot-intent",
    "content-type": "application/json",
  },
  body: JSON.stringify({ text: "What now?" }),
};
function make() {
  const reserve = vi.fn(async () => {});
  const classify = vi.fn(async () => ({
    intent: "get_current_project",
    guidance: "overview",
  }));
  const handler = createHandler({
    origins: [origin],
    parse: (value) => {
      if (typeof value.text !== "string") throw Error("bad input");
      return value;
    },
    reserve,
    classify,
  });
  return { handler, reserve, classify };
}
describe("public endpoint controls", () => {
  it("reserves all counters atomically using a pseudonymous IP and a non-expiring lifetime cap", () => {
    const items = quotaItems("quota", "203.0.113.2", "test-secret", 0);
    expect(items).toHaveLength(4);
    expect(items[0].Update.Key.pk.S).toBe("lifetime");
    expect(items[0].Update.ExpressionAttributeValues[":limit"].N).toBe(
      String(lifetimeLimit),
    );
    expect(items[0].Update.UpdateExpression).not.toContain("expiresAt");
    expect(JSON.stringify(items)).not.toContain("203.0.113.2");
    expect((lifetimeLimit * (4096 * 0.25 + 128 * 1.5)) / 1e6).toBeLessThan(5);
  });
  it("rejects wrong origin, missing consent, bad method, oversized or malformed data before reservation", async () => {
    const { handler, reserve, classify } = make();
    for (const event of [
      {
        ...validEvent,
        headers: { ...validEvent.headers, origin: "https://elsewhere.example" },
      },
      {
        ...validEvent,
        headers: { ...validEvent.headers, "x-twin-approval": "" },
      },
      { ...validEvent, rawPath: "/segment" },
      { ...validEvent, body: "{broken" },
      {
        ...validEvent,
        body: JSON.stringify({ image: "data:image/png;base64,..." }),
      },
      { ...validEvent, body: "x".repeat(4097) },
    ])
      expect((await handler(event)).statusCode).toBeGreaterThanOrEqual(400);
    expect(reserve).not.toHaveBeenCalled();
    expect(classify).not.toHaveBeenCalled();
  });
  it("does not call the model after quota failure and recovers provider failure with 503", async () => {
    const { handler, reserve, classify } = make();
    reserve.mockRejectedValueOnce(
      Object.assign(new Error(), { name: "TransactionCanceledException" }),
    );
    expect((await handler(validEvent)).statusCode).toBe(429);
    expect(classify).not.toHaveBeenCalled();
    classify.mockRejectedValueOnce(new Error("upstream"));
    expect((await handler(validEvent)).statusCode).toBe(503);
    const response = await handler(validEvent);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["access-control-allow-origin"]).toBe(origin);
  });
});
