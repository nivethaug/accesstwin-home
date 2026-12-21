import { existsSync, readFileSync } from "node:fs";
import { AnimationClip, Group, NumberKeyframeTrack } from "three";
import { expect, it } from "vitest";
import { bindRider, rigSize, manualStep, routeStep } from "./src/riderMotion";

const start = { x: 0, y: 0, a: 0 };
it("brakes to rest before reversing with the same stopping distance at different frame rates", () => {
  for (const dt of [0.1, 1 / 30, 1 / 120]) {
    let speed = 1,
      distance = 0;
    for (let frame = 0; frame < 30 && speed > 0; frame++) {
      const step = manualStep(speed, -1, dt);
      expect(step.braking).toBe(true);
      expect(step.end).toBeLessThan(speed);
      distance += step.distance;
      speed = step.end;
    }
    expect(speed).toBe(0);
    expect(distance).toBeCloseTo(0.084, 6);
    expect(manualStep(speed, -1, dt).distance).toBeLessThan(0);
  }
});
it("slows only near the route end, reaches it exactly and advances a zero length route", () => {
  const dt = 1 / 60;
  expect(routeStep(start, [start, { ...start, x: 1 }], 0, dt).braking).toBe(
    false,
  );
  expect(routeStep(start, [start], 0, dt).step).toBeGreaterThan(0);
  let remaining = 0.18,
    previous = dt;
  for (let i = 0; i < 30 && remaining > 0; i++) {
    const { step, braking } = routeStep(
      start,
      [{ ...start, x: remaining * 1.35 }],
      0,
      dt,
    );
    expect(braking).toBe(true);
    expect(step).toBeLessThan(previous);
    previous = step;
    remaining -= step;
  }
  expect(remaining).toBeCloseTo(0, 9);
});
function fixture(reduced = false, push = false) {
  const root = new Group();
  const [left, right, front, frontRight, spine, head] = [
    "RearLeft",
    "RearRight",
    "CasterLeft",
    "CasterRight",
    "Spine",
    "Head",
  ].map((name, i) => {
    const o = new Group();
    o.name = name;
    const caster = i === 2 || i === 3;
    o.position.set(
      caster ? 0.31 : i < 2 ? -0.192 : 0,
      caster ? 0.066 : 0.328,
      i === 1 ? 0.284 : i === 3 ? 0.25 : caster ? -0.25 : -0.284,
    );
    root.add(o);
    return o;
  });
  const clip = new AnimationClip(push ? "PushForward" : "DrivingLean", 1, [
    push
      ? new NumberKeyframeTrack(
          "Spine.rotation[x]",
          [0, 0.5, 1],
          [0.25, 0.5, 0.25],
        )
      : new NumberKeyframeTrack("Spine.rotation[x]", [0, 1], [0, 0.04]),
  ]);
  const rig = bindRider(root, [clip], reduced);
  return { left, right, front, frontRight, spine, head, rig };
}
it.skipIf(!existsSync("src/assets/wheelchair-rig.glb"))(
  "retains the exported GLB skeleton, wheel pivots and driving clip",
  () => {
    const file = readFileSync("src/assets/wheelchair-rig.glb");
    expect(file.toString("ascii", 0, 4)).toBe("glTF");
    const gltf = JSON.parse(
      file.toString("utf8", 20, 20 + file.readUInt32LE(12)),
    );
    expect(gltf.skins[0].joints).toHaveLength(18);
    expect(gltf.animations[0].name).toBe("DrivingLean");
    const rearWidths = [];
    for (const node of gltf.nodes) {
      if (!["RearLeft", "RearRight"].includes(node.name)) continue;
      const tread = gltf.meshes[node.mesh].primitives[0];
      const bounds = gltf.accessors[tread.attributes.POSITION];
      expect(node.translation[1] + bounds.min[1]).toBeCloseTo(0, 3);
      expect(bounds.max[2]).toBeLessThan(0.12);
      expect(bounds.min[2]).toBeGreaterThan(-0.12);
      rearWidths.push(bounds.max[2] - bounds.min[2]);
    }
    expect(rearWidths).toHaveLength(2);
    expect(rearWidths[0]).toBeCloseTo(rearWidths[1], 3);
    expect(gltf.nodes).toEqual(
      expect.arrayContaining(
        [
          "RearLeft",
          "RearRight",
          "CasterLeft",
          "CasterRight",
          "Passenger",
          "Head",
        ].map((name) => expect.objectContaining({ name })),
      ),
    );
  },
);
it("retains the seated propulsion asset and independent wheel pivots", () => {
  const file = readFileSync("src/assets/wheelchair-push.glb");
  const gltf = JSON.parse(
    file.toString("utf8", 20, 20 + file.readUInt32LE(12)),
  );
  const push = gltf.animations.find(
    (a: { name: string }) => a.name === "PushForward",
  );
  expect(push).toBeDefined();
  expect(
    gltf.animations.some((a: { name: string }) => a.name === "TurnStroke"),
  ).toBe(true);
  const wheelNodes = gltf.nodes
    .map((node: { name: string }, index: number) => ({ ...node, index }))
    .filter((node: { name: string }) =>
      /^(Rear|Caster)(Left|Right)$/.test(node.name),
    );
  expect(wheelNodes).toHaveLength(4);
  for (const node of wheelNodes) {
    expect(
      push.channels.some(
        (channel: { target: { node: number } }) =>
          channel.target.node === node.index,
      ),
    ).toBe(false);
  }
});
it("samples the push stroke by accepted rolling distance and reverses the cycle", () => {
  const { spine, left, right, rig } = fixture(false, true);
  const next = { ...start, x: 0.328 * 1.32 };
  expect(spine.rotation.x).toBeCloseTo(0.25);
  rig.update(start, next, rigSize, 0.01);
  expect(spine.rotation.x).toBeCloseTo(0.5);
  expect(left.rotation.z).toBeCloseTo(-1.32);
  expect(right.rotation.z).toBeCloseTo(-1.32);
  rig.update(next, next, rigSize, 0.1);
  expect(spine.rotation.x).toBeCloseTo(0.5);
  expect(left.rotation.z).toBeCloseTo(-1.32);
  rig.update(next, start, rigSize, 0.1);
  expect(spine.rotation.x).toBeCloseTo(0.25);
  expect(left.rotation.z).toBeCloseTo(0);
  rig.update(start, { ...start, a: 0.1 }, rigSize, 0.1);
  expect(spine.rotation.x).toBeCloseTo(0.25);
  expect(left.rotation.z).toBeCloseTo(-right.rotation.z);
});
it("applies the seated pose immediately and keeps it for reduced motion", () => {
  const { spine, left, rig } = fixture(true, true);
  expect(spine.rotation.x).toBeCloseTo(0.25);
  rig.update(start, { ...start, x: 0.328 }, rigSize, 0.1);
  expect(spine.rotation.x).toBeCloseTo(0.25);
  expect(left.rotation.z).toBeCloseTo(-1);
});
it("rolls all wheels forward, stops at a collision and reverses back to rest", () => {
  const { left, right, front, rig, spine } = fixture();
  const next = { ...start, x: 0.328 };
  rig.update(start, next, rigSize, 0.1);
  expect(left.rotation.z).toBeCloseTo(-1);
  expect(right.rotation.z).toBeCloseTo(-1);
  expect(front.rotation.z).toBeCloseTo(-0.328 / 0.066);
  expect(spine.rotation.x).toBeGreaterThan(0);
  rig.update(next, next, rigSize, 0.1);
  expect(left.rotation.z).toBeCloseTo(-1);
  rig.update(next, start, rigSize, 0.1);
  expect(left.rotation.z).toBeCloseTo(0);
  rig.dispose();
});
it("counter-rotates on a pivot, scales with track width and turns the head", () => {
  const { left, right, rig, head } = fixture();
  rig.update(start, { ...start, a: 0.1 }, { ...rigSize, width: 0.8 }, 0.1);
  expect(left.rotation.z).toBeCloseTo((-0.1 * 0.284 * 0.8) / 0.69 / 0.328);
  expect(right.rotation.z).toBeCloseTo(-left.rotation.z);
  expect(head.rotation.y).toBeLessThan(0);
});
it("steers both front casters and counter-rotates rear wheels during a pivot", () => {
  const { front, frontRight, left, right, rig } = fixture();
  rig.update(start, { ...start, a: 0.2 }, rigSize, 0.1);
  expect(front.rotation.order).toBe("YXZ");
  expect(frontRight.rotation.order).toBe("YXZ");
  expect(front.rotation.y).toBeLessThan(0);
  expect(Math.abs(frontRight.rotation.y)).toBeGreaterThan(0);
  expect(Math.abs(front.rotation.z)).toBeGreaterThan(0);
  expect(Math.abs(frontRight.rotation.z)).toBeGreaterThan(0);
  expect(left.rotation.z).toBeCloseTo(-right.rotation.z);
  rig.dispose();
});
it("drives opposite hand phases during pivots and holds both on a blocked step", () => {
  const root = new Group();
  const hands = ["L", "R"].map((side, i) => {
    const wheel = new Group();
    wheel.name = i ? "RearRight" : "RearLeft";
    wheel.position.set(-0.192, 0.328, i ? 0.284 : -0.284);
    const hand = new Group();
    hand.name = "Bip01_" + side + "_Hand";
    root.add(wheel, hand);
    return hand;
  });
  const clips = ["PushForward", "TurnStroke"].map(
    (name, i) =>
      new AnimationClip(
        name,
        1,
        hands.map(
          (h) =>
            new NumberKeyframeTrack(h.name + ".position[x]", [0, 1], [0, i]),
        ),
      ),
  );
  const rig = bindRider(root, clips, false);
  const pose = { ...start, a: 0.3 };
  rig.update(start, pose, rigSize, 0.1);
  const positions = () => hands.map((h) => h.position.x);
  const held = positions();
  expect(held[0]).toBeGreaterThan(held[1]);
  expect(held[1]).toBeGreaterThan(0);
  rig.update(pose, pose, rigSize, 0.1);
  expect(positions()).toEqual(held);
  rig.dispose();
});
it("straightens both casters during subsequent accepted forward travel", () => {
  const { front, frontRight, rig } = fixture();
  let pose = { ...start, a: 0.2 };
  rig.update(start, pose, rigSize, 0.1);
  const priorYaw = [front, frontRight].map((wheel) =>
    Math.abs(wheel.rotation.y),
  );
  for (let i = 0; i < 20; i++) {
    const next = {
      ...pose,
      x: pose.x + 0.12 * Math.cos(pose.a),
      y: pose.y + 0.12 * Math.sin(pose.a),
    };
    rig.update(pose, next, rigSize, 0.1);
    pose = next;
  }
  for (const [i, wheel] of [front, frontRight].entries()) {
    expect(Math.abs(wheel.rotation.y)).toBeLessThan(priorYaw[i]);
    expect(Math.abs(wheel.rotation.y)).toBeLessThan(0.01);
  }
  rig.dispose();
});
it("keeps caster steering and wheel spin stable when movement stops", () => {
  const { front, frontRight, left, right, rig } = fixture();
  const pose = { ...start, a: 0.2 };
  rig.update(start, pose, rigSize, 0.1);
  const wheels = [front, frontRight, left, right];
  const stopped = wheels.map((wheel) => wheel.rotation.toArray());
  for (let i = 0; i < 20; i++) rig.update(pose, pose, rigSize, 0.1);
  expect(wheels.map((wheel) => wheel.rotation.toArray())).toEqual(stopped);
  rig.dispose();
});
it("handles wrapped headings and suppresses head and torso movement for reduced motion", () => {
  const { left, rig, head, spine } = fixture(true);
  rig.update(
    { ...start, a: 2 * Math.PI - 0.02 },
    { ...start, x: 0.1, a: 0.02 },
    rigSize,
    0.1,
  );
  expect(left.rotation.z).toBeCloseTo(-(0.1 + 0.04 * 0.284) / 0.328);
  expect(head.rotation.y).toBe(0);
  expect(spine.rotation.x).toBe(0);
});

function reverseAndBrakeFixture(reduced = false) {
  const root = new Group();
  const wheels = ["RearLeft", "RearRight"].map((name, i) => {
    const wheel = new Group();
    wheel.name = name;
    wheel.position.set(-0.192, 0.328, i ? 0.284 : -0.284);
    root.add(wheel);
    return wheel;
  });
  const hand = new Group();
  hand.name = "Bip01_L_Hand";
  root.add(hand);
  const track = (name: string, values: number[]) =>
    new AnimationClip(name, 1, [
      new NumberKeyframeTrack(hand.name + ".position[x]", [0, 1], values),
    ]);
  const clips = [
    track("PushForward", [0.2, 0.2]),
    track("PushReverse", [1, 2]),
    track("BrakeHold", [3, 4]),
  ];
  return { rig: bindRider(root, clips, reduced), wheels, hand };
}

it("samples the reverse clip in increasing time as accepted travel goes backward", () => {
  const { rig, wheels, hand } = reverseAndBrakeFixture();
  let pose = start;
  for (let i = 0; i < 10; i++) {
    const next = { ...pose, x: pose.x - 0.012 };
    rig.update(pose, next, rigSize, 0.06, false);
    pose = next;
  }
  const firstSample = hand.position.x;
  expect(firstSample).toBeGreaterThan(1);
  expect(firstSample).toBeLessThan(2);
  for (let i = 0; i < 10; i++) {
    const next = { ...pose, x: pose.x - 0.012 };
    rig.update(pose, next, rigSize, 0.06, false);
    pose = next;
  }
  expect(hand.position.x).toBeGreaterThan(firstSample);
  expect(hand.position.x).toBeLessThan(2);
  for (const wheel of wheels) {
    expect(wheel.rotation.z).toBeCloseTo(0.24 / 0.328);
  }
  rig.dispose();
});

it("holds the hand on the rim while braking and settles to idle with wheels frozen", () => {
  const { rig, wheels, hand } = reverseAndBrakeFixture();
  const next = { ...start, x: 0.2 };
  rig.update(start, next, rigSize, 0.1, false);
  const moving = hand.position.x;
  const stopped = wheels.map((wheel) => wheel.rotation.z);
  for (let i = 0; i < 6; i++) rig.update(next, next, rigSize, 0.1, true);
  const hold = hand.position.x;
  expect(hold).toBeGreaterThan(moving);
  expect(hold).toBeGreaterThan(2.5);
  expect(hold).toBeLessThan(3.5);
  for (let i = 0; i < 16; i++) rig.update(next, next, rigSize, 0.1, false);
  expect(hand.position.x).toBeGreaterThan(hold);
  expect(hand.position.x).toBeCloseTo(4, 1);
  expect(wheels.map((wheel) => wheel.rotation.z)).toEqual(stopped);
  rig.dispose();
});

it("keeps the seated hand static during reverse, braking and idle for reduced motion", () => {
  const { rig, wheels, hand } = reverseAndBrakeFixture(true);
  const initial = hand.position.x;
  const next = { ...start, x: -0.2 };
  rig.update(start, next, rigSize, 0.1, false);
  for (let i = 0; i < 16; i++) rig.update(next, next, rigSize, 0.1, true);
  for (let i = 0; i < 16; i++) rig.update(next, next, rigSize, 0.1, false);
  expect(hand.position.x).toBe(initial);
  for (const wheel of wheels) {
    expect(wheel.rotation.z).toBeCloseTo(0.2 / 0.328);
  }
  rig.dispose();
});
