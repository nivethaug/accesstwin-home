import { useMemo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { accessRun, type Input, type Run } from "./workflow";
import type { Source } from "./tools";

type Commit = (data: Run["state"]["data"]) => void;
type Session = {
  input: Input;
  run: Run;
  state: Run["state"];
  source: Source;
  commit?: Commit;
};
export function usePlanWorkflow({
  plan,
  chair,
  limits,
  fixture,
  image,
}: Input) {
  const input = useMemo(
    () => ({ plan, chair, limits, fixture, image }),
    [plan, chair, limits, fixture, image],
  );
  return useWorkflow(input);
}
export function useWorkflow(input: Input | null) {
  const active = useRef<Run | null>(null);
  const [session, setSession] = useState<Session>();
  const launch = useCallback(
    (source: Source = {}, commit?: Commit) => {
      const old = active.current;
      active.current = null;
      old?.cancel();
      if (!input) return;
      const run = accessRun(input, source);
      active.current = run;
      run.subscribe(({ state, type }) => {
        if (active.current !== run) return;
        setSession({ input, run, state, source, commit });
        if (
          commit &&
          ((type === "pause" && state.stage === "CORRECT") ||
            type === "complete")
        )
          commit(state.data);
      });
      void run.start();
    },
    [input],
  );
  useLayoutEffect(() => {
    launch();
    return () => {
      const run = active.current;
      active.current = null;
      run?.cancel();
    };
  }, [launch]);
  const current = session && session.input === input ? session : undefined;
  return { current, launch };
}
export type WorkspaceFlow = ReturnType<typeof useWorkflow>;
