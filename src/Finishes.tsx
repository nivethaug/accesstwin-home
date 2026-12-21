import { useRef, useLayoutEffect, useMemo } from "react";
import { Shape, Vector3, Vector2, Group, PerspectiveCamera } from "three";
import { useThree, useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import type { Plan, P } from "./model";
import { bounds, doorCenter, inside } from "./navigation";
import type { Ride } from "./Rider";

import { Surface } from "./Surfaces";
export function Finishes({
  p,
  ride,
  furnished,
}: {
  p: Plan;
  ride?: Pick<Ride, "chair" | "nav" | "view">;
  furnished: boolean;
}) {
  const rooms = useMemo(
    () =>
      p.rooms.map((r) => {
        const shape = new Shape(r.polygon.map(([x, y]) => new Vector2(x, -y)));
        const { x, y, u, v } = bounds(r.polygon);
        let anchor: P = [(x + u) / 2, (y + v) / 2];
        if (r.corridor) anchor = [x + (u - x) * 0.055, y + (v - y) * 0.87];
        if (/kitchen/i.test(r.name))
          anchor = [x + (u - x) * 0.61, y + (v - y) * 0.41];
        if (!inside(anchor, r.polygon)) {
          for (let j = 1; j < 10; j++) {
            const a: P = [x + ((u - x) * j) / 10, (y + v) / 2];
            if (inside(a, r.polygon)) {
              anchor = a;
              break;
            }
          }
        }
        const overhead: P = [anchor[0], y + (v - y) * 0.23];
        return {
          r,
          shape,
          anchor,
          overhead: inside(overhead, r.polygon) ? overhead : anchor,
          kind: /bath|toilet|shower|wc/i.test(r.name)
            ? ("bath" as const)
            : /kitchen|utility/i.test(r.name)
              ? ("stone" as const)
              : ("oak" as const),
        };
      }),
    [p.rooms],
  );
  const overview = ride?.view === "Isometric" || ride?.view === "Top down";
  const analyze = ride && !furnished && !!ride.nav.start && !ride.nav.reason;
  return (
    <>
      {rooms.map(({ r, shape, anchor, overhead, kind }) => {
        const ok = ride?.nav.routes.has(r.id);
        const label =
          ride?.view === "Top down" ||
          (furnished && /living|lounge/i.test(r.name))
            ? overhead
            : anchor;
        return (
          <group key={r.id}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              position-y={0.002}
              receiveShadow
            >
              <shapeGeometry args={[shape]} />
              <Surface
                type={kind === "oak" ? "oak" : "stone"}
                tint={kind === "bath" ? "#a4aec2" : undefined}
              />
            </mesh>
            {analyze && (
              <mesh rotation={[-Math.PI / 2, 0, 0]} position-y={0.006}>
                <shapeGeometry args={[shape]} />
                <meshBasicMaterial
                  color={ok ? "#2fd68f" : "#ef524d"}
                  transparent
                  opacity={ok ? 0.29 : 0.38}
                  depthWrite={false}
                />
              </mesh>
            )}
            {overview && (
              <Tag
                position={[
                  label[0],
                  furnished
                    ? r.corridor
                      ? 0.45
                      : /bath|kitchen/i.test(r.name)
                        ? 0.43
                        : 1.07
                    : 0.79,
                  label[1],
                ]}
                text={r.name}
                dot={
                  ride?.nav.start && !ride.nav.reason
                    ? ok
                      ? "#05976a"
                      : "#d33b43"
                    : undefined
                }
              />
            )}
          </group>
        );
      })}
      {ride &&
        p.scale !== "unknown" &&
        p.scale !== "estimated" &&
        p.doors
          .filter((d) => d.width < ride.chair.width)
          .map((d) => {
            const [x, z] = doorCenter(p, d),
              w = p.walls.find((w) => w.id === d.wall)!,
              a = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]),
              s = d.width / 2,
              h =
                ride.view === "Eye level"
                  ? 2.01
                  : furnished && ride.view === "Isometric"
                    ? 1.33
                    : 0.95;
            return (
              <group key={d.id} position={[x, 0, z]} rotation={[0, -a, 0]}>
                <Line
                  color="#e5333e"
                  lineWidth={1.8}
                  points={[
                    [-s, 0.025, 0],
                    [-s, h, 0],
                    [s, h, 0],
                    [s, 0.025, 0],
                    [-s, 0.025, 0],
                  ]}
                />
                <Line
                  color="#f12433"
                  lineWidth={3.5}
                  points={[
                    [-s, h, 0],
                    [s, h, 0],
                  ]}
                />
                {[-s, s].map((x) => (
                  <Line
                    key={x}
                    color="#e5333e"
                    lineWidth={3}
                    points={[
                      [x, h, -0.115],
                      [x, h, 0.115],
                    ]}
                  />
                ))}
                <mesh position-y={h / 2}>
                  <boxGeometry args={[d.width, h, 0.06]} />
                  <meshBasicMaterial
                    color="#ec354c"
                    transparent
                    opacity={0.07}
                    depthWrite={false}
                  />
                </mesh>
                <Tag
                  position={[
                    0,
                    h + 0.48,
                    furnished && ride.view === "Isometric" ? -0.23 : 0,
                  ]}
                  denied
                  text={
                    (d.source === "estimated" ||
                    d.source === "unknown" ||
                    (d.source === "calculated" && p.scale !== "calculated")
                      ? "≈ "
                      : "") +
                    Math.round(d.width * 1000) +
                    " mm"
                  }
                />
              </group>
            );
          })}
    </>
  );
}

// Fit the projected bounding corners in the space between camera and drive controls.
export function Frame({
  p,
  view,
  cut,
  high,
  driving,
}: {
  p: Plan;
  view: string;
  cut: boolean;
  high: boolean;
  driving: boolean;
}) {
  const {
    camera,
    size: { width, height },
  } = useThree();
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const fov = view === "Isometric" ? 33 : 45;
    camera.setFocalLength(
      camera.getFilmHeight() / (2 * Math.tan((fov * Math.PI) / 360)),
    );
    camera.clearViewOffset();
    if (view === "Follow" || view === "Eye level") return;
    const top = view === "Top down",
      forward = top
        ? new Vector3(0, 1, 0.0001)
        : new Vector3(0.718, 1.045, 1.24).normalize();
    const right = new Vector3(forward.z, 0, -forward.x).normalize(),
      up = new Vector3().crossVectors(forward, right);
    const center = new Vector3(0, !cut ? 1.35 : high ? 1.2 : 0.46, 0);
    const fy = height / (2 * Math.tan((camera.fov * Math.PI) / 360)),
      freeY = driving ? Math.max(height * 0.56, height - 217) : height * 0.953,
      freeX = width * 0.945;
    const corners: number[][] = [];
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [-1, 1]) {
          const pt = new Vector3(
            x * (p.w / 2 + 0.1),
            y * (cut ? (high ? 1.26 : 0.53) : 1.38),
            z * (p.h / 2 + 0.1),
          );
          corners.push([pt.dot(right), pt.dot(up), pt.dot(forward)]);
        }
    function extent(d: number) {
      const xs = corners.map(([x, , z]) => (fy * x) / (d - z)),
        ys = corners.map(([, y, z]) => (fy * y) / (d - z));
      return {
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
        x: (Math.max(...xs) + Math.min(...xs)) / 2,
        y: (Math.max(...ys) + Math.min(...ys)) / 2,
      };
    }
    let lo = Math.max(...corners.map((c) => c[2])) + 0.2,
      hi = 800;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2,
        e = extent(mid);
      if (e.w > freeX || e.h > freeY) lo = mid;
      else hi = mid;
    }
    camera.position.copy(forward.multiplyScalar(hi)).add(center);
    camera.lookAt(center);
    const e = extent(hi);
    camera.setViewOffset(
      width,
      height,
      e.x,
      (driving ? Math.min(32, height * 0.04) : 0) - e.y,
      width,
      height,
    );
  }, [camera, width, height, p.w, p.h, cut, view, high, driving]);
  return null;
}

// The label belongs to this canvas, even when switching away from a suspended 3D tree.
function Tag({
  position,
  text,
  dot,
  denied = false,
}: {
  position: [number, number, number];
  text: string;
  dot?: string;
  denied?: boolean;
}) {
  const anchor = useRef<Group>(null);
  const gl = useThree((s) => s.gl);
  const label = useRef<HTMLSpanElement>(null);
  const pos = useMemo(() => new Vector3(), []);
  useLayoutEffect(() => {
    const parent = gl.domElement.parentElement;
    const el = document.createElement("span");
    label.current = el;
    el.className = "spaceTag" + (denied ? " denied" : "");
    el.style.cssText =
      "position:absolute;left:0;top:0;pointer-events:none;z-index:" +
      (denied ? 3 : 1);
    el.textContent = text;
    if (dot) {
      const i = document.createElement("i");
      i.style.background = dot;
      el.prepend(i);
    }
    parent?.appendChild(el);
    return () => {
      label.current = null;
      el.remove();
    };
  }, [gl, text, dot, denied]);
  useFrame(({ camera, size }) => {
    const el = label.current;
    if (!anchor.current || !el) return;
    anchor.current.getWorldPosition(pos).project(camera);
    el.style.visibility =
      pos.z < -1 || pos.z > 1 || Math.abs(pos.x) > 1 || Math.abs(pos.y) > 1
        ? "hidden"
        : "visible";
    el.style.transform =
      "translate3d(" +
      ((pos.x + 1) * size.width) / 2 +
      "px," +
      ((1 - pos.y) * size.height) / 2 +
      "px,0) translate(-50%,-50%)";
  });
  return <group ref={anchor} position={position} />;
}
