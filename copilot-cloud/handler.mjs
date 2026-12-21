import { createHmac } from "node:crypto";

export const lifetimeLimit = 4000; // 4,096 input + 128 output tokens per reservation, $4.864 maximum.
export const dailyLimit = 250;
export const perIpLimit = 30;
export const perMinuteLimit = 4;

export function quotaItems(table, ip, secret, now = Date.now()) {
  const day = Math.floor(now / 86400000);
  const minute = Math.floor(now / 60000);
  const hash = createHmac("sha256", secret).update(ip).digest("hex");
  function update(key, limit, expiry) {
    const values = { ":one": { N: "1" }, ":limit": { N: String(limit) } };
    if (expiry) values[":exp"] = { N: String(expiry) };
    return {
      Update: {
        TableName: table,
        Key: { pk: { S: key } },
        UpdateExpression: expiry
          ? "SET expiresAt = :exp ADD #n :one"
          : "ADD #n :one",
        ConditionExpression: "attribute_not_exists(#n) OR #n < :limit",
        ExpressionAttributeNames: { "#n": "count" },
        ExpressionAttributeValues: values,
      },
    };
  }
  return [
    update("lifetime", lifetimeLimit),
    update("global:" + day, dailyLimit, (day + 2) * 86400),
    update("ip:" + day + ":" + hash, perIpLimit, (day + 2) * 86400),
    update("minute:" + minute + ":" + hash, perMinuteLimit, (minute + 2) * 60),
  ];
}

export function createHandler({ origins, parse, reserve, classify }) {
  return async (event) => {
    const headers = Object.fromEntries(
      Object.entries(event.headers ?? {}).map(([key, value]) => [
        key.toLowerCase(),
        value,
      ]),
    );
    const origin = headers.origin;
    const reply = (statusCode, value) => ({
      statusCode,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        ...(origins.includes(origin)
          ? { "access-control-allow-origin": origin, vary: "Origin" }
          : {}),
      },
      body: JSON.stringify(value),
    });
    if (
      event.requestContext?.http?.method !== "POST" ||
      event.rawPath !== "/api/copilot/intent" ||
      !origins.includes(origin) ||
      headers["x-twin-approval"] !== "copilot-intent" ||
      headers["content-type"] !== "application/json"
    )
      return reply(403, {});
    const ip = event.requestContext?.http?.sourceIp;
    if (!ip || event.isBase64Encoded || typeof event.body !== "string")
      return reply(400, {});
    if (Buffer.byteLength(event.body, "utf8") > 4096) return reply(413, {});
    let input;
    try {
      input = parse(JSON.parse(event.body));
    } catch {
      return reply(400, {});
    }
    try {
      await reserve(ip);
    } catch (error) {
      return reply(
        error.name === "TransactionCanceledException" ? 429 : 503,
        {},
      );
    }
    try {
      const result = await classify(input, AbortSignal.timeout(11000));
      return reply(200, result);
    } catch {
      return reply(503, {});
    }
  };
}
