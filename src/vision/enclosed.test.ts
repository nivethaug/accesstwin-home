import { describe, expect, it } from "vitest";
import { area, type P, type Plan } from "../model";
import { geometryError } from "../harness/profiles/access-twin/geometry";
import { enclosedRooms } from "./enclosed";

function plan(edges: [P, P][]): Plan {
  return {
    version: 1,
    name: "Test",
    units: "m",
    w: 10,
    h: 10,
    scale: "unknown",
    walls: edges.map(([a, b], i) => ({ id: `w${i}`, a, b })),
    doors: [],
    rooms: [],
  };
}
const square: [P, P][] = [
  [
    [1, 1],
    [9, 1],
  ],
  [
    [9, 1],
    [9, 9],
  ],
  [
    [9, 9],
    [1, 9],
  ],
  [
    [1, 9],
    [1, 1],
  ],
];

describe("enclosed room proposals", () => {
  it("splits intersected wall spans and includes explicit door thresholds", () => {
    const p = plan([
      ...square,
      [
        [5, 1],
        [5, 9],
      ],
    ]);
    p.doors.push({
      id: "door",
      wall: "w4",
      start: 2,
      width: 1,
      source: "estimated",
    });
    const rooms = enclosedRooms(p);
    expect(rooms.map((r) => area(r.polygon))).toEqual([32, 32]);
    expect(geometryError({ ...p, rooms })).toBeUndefined();
    expect(p.rooms).toEqual([]);
    expect(enclosedRooms(p)).toEqual(rooms);
  });
  it("leaves open walls and separated gaps open", () => {
    expect(enclosedRooms(plan(square.slice(0, 3)))).toEqual([]);
    expect(
      enclosedRooms(
        plan([
          ...square.slice(0, 3),
          [
            [1, 9],
            [1, 1.01],
          ],
        ]),
      ),
    ).toEqual([]);
  });
  it("does not cover disconnected interior walls or nested contours", () => {
    expect(
      enclosedRooms(
        plan([
          ...square,
          [
            [2, 2],
            [3, 3],
          ],
        ]),
      ),
    ).toEqual([]);
    const nested: [P, P][] = [
      [
        [2, 2],
        [3, 2],
      ],
      [
        [3, 2],
        [3, 3],
      ],
      [
        [3, 3],
        [2, 3],
      ],
      [
        [2, 3],
        [2, 2],
      ],
    ];
    expect(
      enclosedRooms(plan([...square, ...nested])).map((r) => area(r.polygon)),
    ).toEqual([1]);
  });
  it("recovers an enclosed face with external wall overhangs", () => {
    const p = plan([
      [
        [0, 1],
        [10, 1],
      ],
      [
        [9, 0],
        [9, 10],
      ],
      [
        [0, 9],
        [10, 9],
      ],
      [
        [1, 0],
        [1, 10],
      ],
    ]);
    expect(enclosedRooms(p).map((r) => area(r.polygon))).toEqual([64]);
  });
  it("does not add duplicate proposals to an already labelled plan", () => {
    const p = plan(square);
    p.rooms = [
      {
        id: "room",
        name: "Kitchen",
        polygon: [
          [1, 1],
          [9, 1],
          [9, 9],
          [1, 9],
        ],
      },
    ];
    expect(enclosedRooms(p)).toEqual([]);
  });
});
