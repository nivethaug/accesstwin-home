import {
  DynamoDBClient,
  TransactWriteItemsCommand,
} from "@aws-sdk/client-dynamodb";
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import { copilotRequest, routeQuestion } from "../copilot-server.ts";
import { vertexRates, vertexSession } from "../copilot-vertex.ts";
import { ledger } from "../src/harness/core/usage.ts";
import { createHandler, quotaItems } from "./handler.mjs";
const ddb = new DynamoDBClient({ maxAttempts: 1 });
const secrets = new SecretsManagerClient({ maxAttempts: 1 });
let cached;
async function credentials(signal) {
  if (!cached) {
    const result = await secrets.send(
      new GetSecretValueCommand({ SecretId: process.env.CREDENTIAL_SECRET }),
      { abortSignal: signal },
    );
    if (!result.SecretString) throw Error("Missing server credential");
    cached = result.SecretString;
  }
  return cached;
}
const vertex = vertexSession(credentials);
export const handler = createHandler({
  origins: (process.env.ALLOWED_ORIGINS ?? "").split(",").filter(Boolean),
  parse: (value) => copilotRequest.parse(value),
  reserve: async (ip) => {
    const secret = await credentials(AbortSignal.timeout(2500));
    const salt = JSON.parse(secret).private_key;
    if (!salt) throw Error("Missing server credential");
    await ddb.send(
      new TransactWriteItemsCommand({
        TransactItems: quotaItems(process.env.QUOTA_TABLE, ip, salt),
      }),
      { abortSignal: AbortSignal.timeout(2500) },
    );
  },
  classify: (input, signal) =>
    routeQuestion(
      {
        vertex,
        usage: ledger({ calls: 1, tokens: 4224, usd: 0.002 }, vertexRates),
      },
      input,
      signal,
    ),
});
