import { it, expect } from "vitest";
import { samples, pieces, validate, area, length, scalePlan } from "./model";
import { analyze } from "./extract";
for (const p of samples) {
  it(p.name + " preserves floor area and opening dimensions", () => {
    expect(p.rooms.reduce((s, r) => s + area(r.polygon), 0)).toBeCloseTo(
      p.w * p.h,
    );
    expect(
      pieces(p).reduce((s, w) => s + length(w.a, w.b), 0) +
        p.doors.reduce((s, d) => s + d.width, 0),
    ).toBeCloseTo(p.walls.reduce((s, w) => s + length(w.a, w.b), 0));
    expect(scalePlan(p, 2).doors[0].width).toBeCloseTo(2 * p.doors[0].width);
  });
}
const p = samples[0];
it("rejects an overlapping or oversize door and duplicate IDs", () => {
  for (const d of [
    { ...p.doors[0], id: "other" },
    { ...p.doors[0], width: 10 },
    { ...p.doors[0], id: "w2", start: 0 },
  ])
    expect(validate.safeParse({ ...p, doors: [...p.doors, d] }).success).toBe(
      false,
    );
});
it("keeps the narrow opening in sample 1", () =>
  expect(p.doors[0].width).toBe(0.68));
it("never invents walls on a blank image", () =>
  expect(analyze(new Uint8ClampedArray(40000), 100, 100, p).walls).toHaveLength(
    0,
  ));
it("rejects a door without a parent wall", () =>
  expect(validate.safeParse({ ...p, walls: [] }).success).toBe(false));
