import { expect, it } from "vitest";
import { normalizeDraft } from "./vision";
import { samples } from "./src/model";
it("discards provider verification claims", () => {
  const p = samples[0];
  const draft = normalizeDraft(
    {
      ...p,
      scale: "user-confirmed",
      doors: p.doors.map((d) => ({ ...d, source: "user-confirmed" })),
    },
    p.w,
    p.h,
  );
  expect(draft.scale).toBe("unknown");
  expect(draft.doors.every((d) => d.source === "estimated")).toBe(true);
});
it("rejects malformed vision responses", () =>
  expect(() => normalizeDraft({ walls: [] }, 10, 10)).toThrow());
it("refuses to inherit AI claims about obstacles and maneuvering space", () => {
  const p = samples[0];
  const draft = normalizeDraft(
    {
      ...p,
      obstacles: [{ id: "sofa", a: [1, 1], b: [3, 3], verified: true }],
      rooms: p.rooms.map((r) => ({ ...r, measuredTurn: 2, measuredWidth: 2 })),
    },
    p.w,
    p.h,
  );
  expect(draft.obstacles).toBeUndefined();
  expect(draft.rooms[0]).not.toHaveProperty("measuredTurn");
  expect(draft.rooms[0]).not.toHaveProperty("measuredWidth");
});
