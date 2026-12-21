import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import tailwind from "@tailwindcss/vite";
import { copilotConfig, copilotServer } from "./copilot-server.ts";
export default defineConfig(({ command, mode }) => {
  const config =
    command === "serve" && mode === "copilot"
      ? copilotConfig(
          loadEnv(mode, process.cwd(), [
            "ENABLE_EXTERNAL_COPILOT",
            "COPILOT_",
            "GOOGLE_APPLICATION_CREDENTIALS",
          ]),
        )
      : undefined;
  const endpoint =
    command === "build" &&
    /^https:\/\/[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com\/api\/copilot\/intent$/.test(
      process.env.PUBLIC_COPILOT_ENDPOINT ?? "",
    )
      ? process.env.PUBLIC_COPILOT_ENDPOINT
      : undefined;
  return {
    define: {
      __VISION__: "null",
      __SEGMENT__: "false",
      __COPILOT_PROVIDER__: JSON.stringify(Boolean(config || endpoint)),
      __COPILOT_ENDPOINT__: JSON.stringify(endpoint ?? "/api/copilot/intent"),
    },
    plugins: [react(), tailwind(), copilotServer(config)],
    server: { host: "127.0.0.1" },
  };
});
