// Server only. Use the same Google service-account exchange as the vision benchmark.
import { readFile } from "node:fs/promises";
import { sign } from "node:crypto";
import { z } from "zod";
import type { Connection } from "./vision-providers.ts";
import { intentNames, guidanceNames } from "./src/copilot/provider.ts";

export const vertexModel = "gemini-3.1-flash-lite";
export const vertexRates = { inputPerMillion: 0.25, outputPerMillion: 1.5 };
const account = z.object({
  type: z.literal("service_account"),
  project_id: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
  client_email: z.string().email(),
  private_key: z.string().startsWith("-----BEGIN PRIVATE KEY-----"),
});
const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const aud = "https://oauth2.googleapis.com/token";

export function vertexSession(
  path: string | ((signal: AbortSignal) => Promise<string>),
) {
  let cached: { connection: Connection; expires: number } | undefined;
  return async (signal: AbortSignal): Promise<Connection> => {
    signal.throwIfAborted();
    if (cached && cached.expires > Date.now() + 60000) return cached.connection;
    const key = account.parse(
      JSON.parse(
        typeof path === "string"
          ? await readFile(path, { encoding: "utf8", signal })
          : await path(signal),
      ),
    );
    const iat = Math.floor(Date.now() / 1000);
    const claims =
      encode({ alg: "RS256", typ: "JWT" }) +
      "." +
      encode({
        iss: key.client_email,
        scope: "https://www.googleapis.com/auth/cloud-platform",
        aud,
        iat,
        exp: iat + 3600,
      });
    const assertion =
      claims +
      "." +
      sign("RSA-SHA256", Buffer.from(claims), key.private_key).toString(
        "base64url",
      );
    const res = await fetch(aud, {
      method: "POST",
      signal,
      redirect: "error",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!res.ok) throw Error("Google authentication unavailable");
    const token = z
      .object({
        access_token: z.string().min(1),
        expires_in: z.number().positive(),
      })
      .parse(await res.json());
    const connection: Connection = {
      provider: "gemini",
      model: vertexModel,
      vertexProject: key.project_id,
      key: token.access_token,
      responseSchema: {
        type: "OBJECT",
        properties: {
          intent: { type: "STRING", enum: [...intentNames, "decline"] },
          guidance: { type: "STRING", enum: Object.keys(guidanceNames) },
        },
        required: ["intent", "guidance"],
      },
    };
    cached = { connection, expires: iat * 1000 + token.expires_in * 1000 };
    return connection;
  };
}
