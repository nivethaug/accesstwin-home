import type { Snapshot, Event } from "./types";
export function createState<D, S>(data: D, stage: S) {
  let state: Snapshot<D, S> = {
    data,
    stage,
    index: 0,
    status: "idle",
    attempts: 0,
    retries: 0,
    message: "",
  };
  const listeners = new Set<(event: Event<D, S>) => void>();
  return {
    get current() {
      return state;
    },
    subscribe(fn: (event: Event<D, S>) => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    emit(
      type: Event<D, S>["type"],
      patch: Partial<Snapshot<D, S>> = {},
      gate?: string,
    ) {
      state = Object.freeze({ ...state, ...patch });
      const event = { type, state, gate };
      for (const listener of listeners) {
        try {
          listener(event);
        } catch (error) {
          console.error("Workflow listener failed", error);
        }
      }
    },
  };
}
export type Store<D, S> = ReturnType<typeof createState<D, S>>;
