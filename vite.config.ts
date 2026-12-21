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
  return {
    define: {
      __VISION__: "null",
      __SEGMENT__: "false",
      __COPILOT_PROVIDER__: JSON.stringify(Boolean(config)),
    },
    plugins: [react(), tailwind(), copilotServer(config)],
    server: { host: "127.0.0.1" },
  };
});
