import { rolldown } from "rolldown";
import fs from "node:fs/promises";
await fs.mkdir("proof/copilot-lambda", { recursive: true });
const bundle = await rolldown({
  input: "copilot-cloud/lambda.mjs",
  platform: "node",
  external: [/^node:/, /^@aws-sdk\//],
});
await bundle.write({
  file: "proof/copilot-lambda/index.mjs",
  format: "esm",
  minify: true,
});
await bundle.close();
