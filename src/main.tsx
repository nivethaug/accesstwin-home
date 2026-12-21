import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { completeRemoteCallback } from "./vision/remote";

const Workspace =
  import.meta.env.DEV && location.pathname === "/timing"
    ? lazy(() => import("./Trials"))
    : App;
if (!(import.meta.env.DEV && completeRemoteCallback())) createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback="Opening workspace…">
      <Workspace />
    </Suspense>
  </StrictMode>,
);
