import riderUrl from "./assets/wheelchair-push.glb?url";
import {
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject,
} from "react";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  bindRider,
  rigSize,
  routeStep,
  segmentSeconds,
  manualStep,
  type RiderMotion,
} from "./riderMotion";
import { useFrame } from "@react-three/fiber";
import { Shadow, Line, useGLTF } from "@react-three/drei";
import { Group, Mesh, SkinnedMesh } from "three";
import type { Plan } from "./model";
import { type Pose, type Chair, type routeMap } from "./navigation";
export type Ride = {
  chair: Chair;
  nav: ReturnType<typeof routeMap>;
  room: string;
  view: string;
  keys: RefObject<Set<string>>;
  cursor: RefObject<number>;
  position: RefObject<Pose | undefined>;
  report: (s: string) => void;
  status: string;
  commit: (q: Pose, i: number) => void;
  asset?: string;
  ready: () => void;
};
type MotionRef = RefObject<RiderMotion | null>;
function Asset({
  url,
  motion: motionRef,
}: {
  url: string;
  motion?: MotionRef;
}) {
  const { scene: original, animations } = useGLTF(url);
  const scene = useMemo(() => clone(original), [original]);
  useLayoutEffect(() => {
    scene.traverse((child) => {
      if (child instanceof Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    const rig = bindRider(
      scene,
      animations,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    if (motionRef) motionRef.current = rig;
    return () => {
      if (motionRef) motionRef.current = null;
      rig.dispose();
      scene.traverse((child) => {
        if (child instanceof SkinnedMesh) child.skeleton.dispose();
      });
    };
  }, [scene, animations, motionRef]);
  return <primitive object={scene} />;
}
function Wheelchair({
  ride: r,
  motion,
}: {
  ride: Pick<Ride, "chair" | "asset">;
  motion?: MotionRef;
}) {
  const { width: w, length: l } = r.chair;
  if (r.asset)
    return (
      <group scale={[l / rigSize.length, 1, w / rigSize.width]}>
        <Asset url={r.asset} motion={motion} />
      </group>
    );
  return (
    <group scale={[l / 1.1, 1, w / 0.7]}>
      {[-1, 1].map((side) => (
        <group key={side}>
          {[
            [-0.2, 0.307, 0.28, 0.316],
            [0.34, 0.103, 0.078, 0.233],
          ].map(([x, y, r, z]) => (
            <group key={x} position={[x, y, side * z]}>
              <mesh castShadow>
                <torusGeometry args={[r, 0.026, 10, 36]} />
                <meshStandardMaterial color="#182537" />
              </mesh>
              {Array.from({ length: 8 }, (_, i) => (
                <mesh key={i} rotation={[0, 0, (i * Math.PI) / 8]}>
                  <boxGeometry args={[r * 2, 0.009, 0.013]} />
                  <meshStandardMaterial color="#8d9cb3" />
                </mesh>
              ))}
              <mesh>
                <sphereGeometry args={[0.034]} />
                <meshStandardMaterial color="#255cff" />
              </mesh>
            </group>
          ))}
          <mesh position={[0.06, 0.29, side * 0.22]} rotation={[0, 0, -0.39]}>
            <boxGeometry args={[0.66, 0.046, 0.04]} />
            <meshStandardMaterial color="#2b64e9" />
          </mesh>
          <mesh position={[-0.26, 0.63, side * 0.24]}>
            <boxGeometry args={[0.04, 0.73, 0.045]} />
            <meshStandardMaterial color="#445272" />
          </mesh>
          <mesh position={[-0.05, 0.68, side * 0.245]}>
            <boxGeometry args={[0.46, 0.05, 0.06]} />
            <meshStandardMaterial color="#182537" />
          </mesh>
          <mesh position={[0.19, 0.54, side * 0.24]}>
            <boxGeometry args={[0.04, 0.28, 0.04]} />
            <meshStandardMaterial color="#314775" />
          </mesh>
        </group>
      ))}
      <mesh castShadow position={[0, 0.45, 0]}>
        <boxGeometry args={[0.5, 0.095, 0.46]} />
        <meshStandardMaterial color="#2048ae" />
      </mesh>
      <mesh castShadow position={[-0.26, 0.72, 0]}>
        <boxGeometry args={[0.085, 0.47, 0.46]} />
        <meshStandardMaterial color="#2660ec" />
      </mesh>
      <mesh position={[0.435, 0.109, 0]}>
        <boxGeometry args={[0.21, 0.04, 0.39]} />
        <meshStandardMaterial color="#304463" />
      </mesh>
      <mesh position={[0.32, 0.29, 0]} rotation={[0, 0, 0.52]}>
        <boxGeometry args={[0.038, 0.39, 0.36]} />
        <meshStandardMaterial color="#587196" />
      </mesh>
      <mesh position={[0.76, 0.045, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.12, 0.25, 4]} />
        <meshBasicMaterial color="#174dea" />
      </mesh>
    </group>
  );
}
export default function Rider({
  ride: r,
  plan: p,
}: {
  ride: Ride;
  plan: Plan;
}) {
  const ref = useRef<Group>(null);
  const motion = useRef<RiderMotion | null>(null);
  const speed = useRef(0);
  const initialized = useRef(false);
  const path = r.nav.routes.get(r.room);
  useFrame(({ camera }, delta) => {
    if (!initialized.current) {
      initialized.current = true;
      r.ready();
    }
    let q = r.position.current;
    if (!q || !ref.current) return;
    const before = q;
    const dt = Math.min(delta, 0.1);
    const down = (a: string, b: string) =>
      Number(r.keys.current.has(a) || r.keys.current.has(b));
    const turn = down("d", "arrowright") - down("a", "arrowleft"),
      go = down("w", "arrowup") - down("s", "arrowdown");
    let cursor = r.cursor.current;
    function report(s: string) {
      if (r.status !== s) r.report(s);
    }
    let braking = false;
    if (r.status !== "Manual driving" || !document.hasFocus())
      speed.current = 0;
    if (go || turn || speed.current) {
      cursor = -1;
      // Brake through the same swept collision checks as a normal input.
      // A blocked step, reset, focus loss or route takeover cancels momentum.
      const step = manualStep(speed.current, go, dt);
      braking = step.braking && !turn;
      const next = r.nav.field.move(q, step.distance, turn * dt * 1.85);
      speed.current = next === q ? 0 : step.end;
      report(q === next ? "Movement blocked" : "Manual driving");
      q = next;
    } else if (r.status === "Navigating" && path && cursor >= 0) {
      const timing = routeStep(q, path, cursor, dt);
      braking = timing.braking;
      let left = timing.step;
      while (left > 0 && cursor < path.length) {
        const to = path[cursor],
          t: number = segmentSeconds(q, to);
        if (t <= left + 1e-10) {
          q = to;
          cursor++;
          left -= t;
        } else {
          const f: number = left / t;
          q = {
            x: q.x + (to.x - q.x) * f,
            y: q.y + (to.y - q.y) * f,
            a: q.a + (to.a - q.a) * f,
          };
          left = 0;
        }
      }
      if (cursor >= path.length) {
        cursor = -1;
        r.report("Arrived");
      }
    }
    motion.current?.update(before, q, r.chair, dt, braking);
    r.commit(q, cursor);
    ref.current.position.set(q.x, 0, q.y);
    ref.current.rotation.y = -q.a;
    const x = q.x - p.w / 2,
      z = q.y - p.h / 2,
      u = Math.cos(q.a),
      v = Math.sin(q.a);
    if (r.view === "Follow") {
      camera.position.set(x - 2.55 * u, 2.5, z - 2.55 * v);
      camera.lookAt(x + 0.45 * u, 0.4, z + 0.45 * v);
    }
    if (r.view === "Eye level") {
      camera.position.set(x, 1.18, z);
      camera.lookAt(x + u, 1.13, z + v);
    }
  });
  return (
    <>
      {path && <Route path={path} />}
      {r.nav.start && (
        <group ref={ref} visible={r.view !== "Eye level"}>
          <Suspense fallback={null}>
            <Shadow
              position={[0, 0.025, 0]}
              opacity={0.58}
              scale={[r.chair.length * 1.42, r.chair.width * 1.67, 1]}
            />
            <Wheelchair ride={r} motion={motion} />
          </Suspense>
        </group>
      )}
    </>
  );
}

export function Preview({
  nav,
  chair,
  destination,
}: Pick<Ride, "nav" | "chair"> & { destination?: string }) {
  const q = nav.start,
    path = destination ? nav.routes.get(destination) : undefined;
  if (!q) return null;
  return (
    <>
      {path && <Route path={path} />}
      <group position={[q.x, 0, q.y]} rotation-y={-q.a}>
        <Shadow
          position-y={0.025}
          opacity={0.58}
          scale={[chair.length * 1.42, chair.width * 1.67, 1]}
        />
        <Suspense fallback={null}>
          <Wheelchair ride={{ chair, asset: riderUrl }} />
        </Suspense>
      </group>
    </>
  );
}
function Route({ path }: { path: Pose[] }) {
  if (!path.length) return null;
  return (
    <>
      <Directions path={path} />
      {path.length > 1 && (
        <Line
          points={path.map(
            (q) => [q.x, 0.035, q.y] as [number, number, number],
          )}
          color="#1463ff"
          lineWidth={3.4}
        />
      )}
    </>
  );
}
function Directions({ path }: { path: Pose[] }) {
  const pulse = useRef<Mesh>(null),
    end = path[path.length - 1];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useFrame(({ clock }) => {
    if (pulse.current && !reduced)
      pulse.current.scale.setScalar(1 + 0.16 * Math.sin(clock.elapsedTime * 4));
  });
  const arrows: number[] = [];
  let distance = 0.04;
  for (let j = 1; j < path.length; j++) {
    distance += Math.hypot(
      path[j].x - path[j - 1].x,
      path[j].y - path[j - 1].y,
    );
    if (
      distance > 1.06 &&
      Math.hypot(path[j].x - end.x, path[j].y - end.y) > 0.44
    ) {
      arrows.push(j);
      distance = 0;
    }
  }
  return (
    <>
      {arrows.map((i) => {
        const q = path[i],
          prev = path[i - 1],
          dx = q.x - prev.x,
          dz = q.y - prev.y;

        return (
          <group
            key={i}
            position={[q.x, 0.053, q.y]}
            rotation={[0, -Math.atan2(dz, dx), 0]}
          >
            <Line
              points={[
                [-0.096, 0, -0.115],
                [0.06, 0, 0],
                [-0.096, 0, 0.115],
              ]}
              color="#1344c4"
              lineWidth={4.8}
            />
            <Line
              points={[
                [-0.096, 0.01, -0.115],
                [0.06, 0.01, 0],
                [-0.096, 0.01, 0.115],
              ]}
              color="white"
              lineWidth={2.1}
            />{" "}
          </group>
        );
      })}
      <group position={[end.x, 0.048, end.y]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh ref={pulse}>
          <ringGeometry args={[0.15, 0.193, 40]} />
          <meshBasicMaterial color="#195feb" transparent opacity={0.66} />
        </mesh>
        <mesh>
          <circleGeometry args={[0.113, 36]} />
          <meshBasicMaterial color="#fff" />
        </mesh>
        <mesh position-z={0.005}>
          <circleGeometry args={[0.08, 36]} />
          <meshBasicMaterial color="#184dd5" />
        </mesh>
      </group>
    </>
  );
}
