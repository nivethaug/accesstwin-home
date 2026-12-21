import {
  AnimationMixer,
  LoopOnce,
  MathUtils,
  Quaternion,
  Vector3,
  AnimationClip,
  type Object3D,
} from "three";
import type { Chair, Pose } from "./navigation";

export const rigSize = { length: 1.04, width: 0.69 };
// The seated push covers 0.88 radians in the first 8 of 24 frame intervals.
const pushCycleAngle = 0.88 * 3;

// Integrate a linear slowdown over the final part of the verified route.
// All distances here are expressed as seconds at normal playback speed.
export function routeStep(
  from: Pose,
  path: Pose[],
  cursor: number,
  dt: number,
) {
  const zone = 0.19;
  let remaining = 0;
  for (let i = cursor; i < path.length && remaining < zone + dt; i++) {
    const to = path[i];
    remaining += segmentSeconds(from, to);
    from = to;
  }
  if (!remaining || remaining >= zone + dt)
    return { step: dt, braking: !remaining };
  const cruise = Math.max(0, remaining - zone);
  const timeLeft = 2 * Math.sqrt(zone * (remaining - cruise));
  const after = Math.max(0, timeLeft - (dt - cruise));
  return { step: remaining - after ** 2 / (4 * zone), braking: true };
}

export function segmentSeconds(from: Pose, to: Pose) {
  return (
    Math.hypot(to.x - from.x, to.y - from.y) / 1.35 +
    Math.abs(to.a - from.a) / 2.15
  );
}

// Normalized drive input. Stop at zero before reversing and integrate only
// the part of a frame spent slowing down, including at low frame rates.
export function manualStep(start: number, go: number, dt: number) {
  const braking = !!start && start * go <= 0;
  const target = braking ? 0 : go;
  const ramp = braking ? 0.14 : 0.1;
  const duration = Math.abs(target - start) * ramp;
  const active = Math.min(dt, duration);
  const end =
    duration <= dt
      ? target
      : start + (Math.sign(target - start) * active) / ramp;
  const distance =
    (((start + end) * active) / 2 + target * (dt - active)) * 1.2;
  return { braking, end, distance };
}

// Read the two accepted poses, never the requested keyboard or route velocity.
// Blender +Y maps to local -Z (the chair's left). Positive map yaw turns right.
export function bindRider(
  root: Object3D,
  clips: AnimationClip[],
  reduced: boolean,
) {
  const wheels = ["RearLeft", "RearRight", "CasterLeft", "CasterRight"]
    .map((name) => root.getObjectByName(name))
    .filter((w) => w && w.position.y > 0);
  const push = clips.find((c) => c.name === "PushForward");
  const clip = push ?? clips.find((c) => c.name === "DrivingLean");
  const rearRadius = root.getObjectByName("RearLeft")?.position.y ?? 0.328;
  const mixer = new AnimationMixer(root);
  const turn = push && clips.find((c) => c.name === "TurnStroke");
  const rearLeft = root.getObjectByName("RearLeft");
  const rearRight = root.getObjectByName("RearRight");
  const axle = rearLeft?.position.x ?? 0;
  // Split the stable-torso take into disjoint channels. The forward take
  // still controls every joint when the rider straightens out.
  const steering =
    turn && rearLeft && rearRight
      ? [rearLeft, rearRight, null].map((wheel, i) => {
          const tracks = turn.tracks.filter((track) => {
            const side =
              /^Bip01[_ ]([LR])[_ ](Clavicle|UpperArm|Forearm|Hand|Finger)/.exec(
                track.name,
              )?.[1];
            return side === ["L", "R", undefined][i];
          });
          const take = new AnimationClip("turn" + i, turn.duration, tracks);
          const layer = mixer.clipAction(take).setEffectiveWeight(0).play();
          return { wheel, layer, phase: 1 / 6 };
        })
      : [];
  let blend = 0;
  function optionalTake(name: string) {
    const take = push && clips.find((c) => c.name === name);
    if (!take) return;
    const layer = mixer.clipAction(take).setLoop(LoopOnce, 1);
    layer.clampWhenFinished = true;
    return layer.setEffectiveWeight(0).play();
  }
  const reverse = optionalTake("PushReverse");
  const hold = optionalTake("BrakeHold");
  let reverseWeight = 0,
    reversePhase = 0;
  let brakeWeight = hold ? 1 : 0,
    brakeInput = brakeWeight,
    stopped = 1.3;
  if (hold) {
    hold.time = hold.getClip().duration * 0.999;
    hold.setEffectiveWeight(1);
  }
  const action = clip && mixer.clipAction(clip);
  if (action) {
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveWeight(1 - brakeWeight).play();
    // The new asset's bind pose is standing. Sample the seated pose immediately,
    // including in previews and for users who prefer reduced motion.
    mixer.update(0);
  }
  const head =
    root.getObjectByName("Bip01_Head") ??
    root.getObjectByName("Bip01 Head") ??
    root.getObjectByName("Head");
  const neutral = head?.quaternion.clone();
  const parentRotation = new Quaternion();
  const glanceAxis = new Vector3();
  let phase = 0;
  let lean = 0,
    glance = 0;
  return {
    update(
      before: Pose,
      after: Pose,
      chair: Chair,
      dt: number,
      braking = false,
    ) {
      const yaw =
        MathUtils.euclideanModulo(after.a - before.a + Math.PI, 2 * Math.PI) -
        Math.PI;
      const a = before.a + yaw / 2;
      const travel =
        (after.x - before.x) * Math.cos(a) + (after.y - before.y) * Math.sin(a);
      for (const w of wheels) {
        if (!w) continue;
        let distance =
          travel - (yaw * w.position.z * chair.width) / rigSize.width;
        if (w.name.startsWith("Caster")) {
          const lateral =
            (yaw * (w.position.x - axle) * chair.length) / rigSize.length;
          const roll = Math.hypot(distance, lateral);
          if (!roll) continue;
          w.rotation.order = "YXZ";
          // A caster can roll backwards. Choose the closer orientation
          // modulo half a revolution and steer only as the chair travels.
          const delta = -Math.atan2(lateral, distance) - w.rotation.y;
          const steer = delta - Math.round(delta / Math.PI) * Math.PI;
          w.rotation.y += steer * (1 - Math.exp(-roll / 0.045));
          distance =
            distance * Math.cos(w.rotation.y) -
            lateral * Math.sin(w.rotation.y);
        }
        w.rotation.z -=
          distance / ((w.position.y * chair.length) / rigSize.length);
      }
      if (reduced || dt <= 0 || !clip) return;
      if (push) {
        const cycleDistance =
          (pushCycleAngle * rearRadius * chair.length) / rigSize.length;
        const moving = !!(travel || yaw);
        const wasIdle = stopped > 0.45;
        stopped = moving ? 0 : stopped + dt;
        if (hold) {
          // Hold the rims during braking, then ease to the supported rest pose.
          // Preserve the settled pose while its weight fades on departure.
          if (!moving || (braking && !wasIdle)) {
            const settle = MathUtils.clamp((stopped - 0.24) / 0.76, 0, 0.999);
            hold.time = settle * hold.getClip().duration;
          }
          brakeInput = MathUtils.damp(
            brakeInput,
            !moving || braking ? 1 : 0,
            19,
            dt,
          );
          brakeWeight = MathUtils.damp(brakeWeight, brakeInput, 15, dt);
          hold.setEffectiveWeight(brakeWeight);
          if (wasIdle && moving) {
            phase = reversePhase = 0;
            for (const part of steering) part.phase = 1 / 6;
          }
        }
        if (reverse) {
          if (travel < 0)
            reversePhase = (reversePhase - travel / cycleDistance) % 1;
          if (travel)
            reverseWeight = MathUtils.damp(
              reverseWeight,
              travel < 0 ? 1 : 0,
              18,
              dt,
            );
          reverse.time = reversePhase * reverse.getClip().duration;
        }
        if (!reverse || travel > 0)
          phase = MathUtils.euclideanModulo(phase + travel / cycleDistance, 1);
        if (steering.length && moving) {
          const turnDistance = (Math.abs(yaw) * chair.width) / 2;
          const total = Math.abs(travel) + turnDistance;
          const target = Math.min(1, (2 * turnDistance) / total);
          blend += (target - blend) * (1 - Math.exp(-total / 0.045));
          for (const part of steering) {
            if (part.wheel) {
              const distance =
                travel -
                (yaw * part.wheel.position.z * chair.width) / rigSize.width;
              part.phase = MathUtils.euclideanModulo(
                part.phase + distance / cycleDistance,
                1,
              );
            }
            part.layer.time = part.phase * part.layer.getClip().duration;
            if (blend < 0.001) part.phase = 1 / 6;
          }
        }
        const straight = (1 - brakeWeight) * (1 - blend);
        action?.setEffectiveWeight(straight * (1 - reverseWeight));
        reverse?.setEffectiveWeight(straight * reverseWeight);
        for (const part of steering)
          part.layer.setEffectiveWeight(blend * (1 - brakeWeight));
      } else {
        lean = MathUtils.damp(
          lean,
          MathUtils.clamp(travel / (dt * 1.2), 0, 1),
          8,
          dt,
        );
      }
      glance = MathUtils.damp(
        glance,
        MathUtils.clamp((-yaw / dt) * 0.09, -0.2, 0.2),
        9,
        dt,
      );
      // Undo the previous additive glance before the mixer samples the next
      // head pose, which can include authored motion in the propulsion clip.
      if (head && neutral) head.quaternion.copy(neutral);
      if (action) action.time = (push ? phase : lean * 0.999) * clip.duration;
      mixer.update(0);
      if (head && neutral) {
        neutral.copy(head.quaternion);
        // Apply yaw about the upright axis despite the Rocketbox bone axes.
        glanceAxis.set(0, 1, 0);
        if (head.parent) {
          head.parent.getWorldQuaternion(parentRotation);
          glanceAxis.applyQuaternion(parentRotation.invert());
        }
        head.rotateOnWorldAxis(glanceAxis, glance);
      }
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}
export type RiderMotion = ReturnType<typeof bindRider>;
