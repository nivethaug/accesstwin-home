import { weave, print } from "./Textiles";
import { Mesh, MeshStandardMaterial, Vector3, CatmullRomCurve3 } from "three";
import { memo, useMemo } from "react";
import { Surface } from "./Surfaces";
import { Suspense } from "react";
import { Clone, useGLTF, Shadow } from "@react-three/drei";
function Decor({ name }: { name: string }) {
  const { scene } = useGLTF("/pbr/" + name + ".glb");
  const model = useMemo(() => {
    if (name !== "linen") return scene;
    const copy = scene.clone();
    copy.traverse((o) => {
      if (
        o instanceof Mesh &&
        o.material instanceof MeshStandardMaterial &&
        o.material.name !== "Legs"
      ) {
        const m = (o.material = o.material.clone());
        m.map = m.bumpMap = weave;
        m.bumpScale = 0.002;
        m.color.set(m.name === "Oatmeal" ? "#bf9f80" : "#fff1d8");
        m.roughness = 0.94;
      }
    });
    return copy;
  }, [scene, name]);
  return <Clone object={model} castShadow receiveShadow />;
}
import { bounds, doorCenter } from "./navigation";
import { RoundedBox } from "@react-three/drei";
import type { Plan } from "./model";
const oak = "#996338",
  linen = "#fff8ed";
function block(
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  color: string,
  y = 0,
) {
  return (
    <RoundedBox
      args={[w, h, d]}
      radius={Math.min(0.035, h / 4, w / 4, d / 4)}
      smoothness={1}
      position={[x + w / 2, y + h / 2, z + d / 2]}
      castShadow
      receiveShadow
    >
      {[oak, "#b28153", "#b88353", "#936241"].includes(color) ? (
        <Surface type="veneer" />
      ) : color === "rug" ? (
        <meshStandardMaterial
          map={weave}
          bumpMap={weave}
          bumpScale={0.012}
          color="#f7e7d0"
        />
      ) : color === "quartz" ? (
        <Surface type="plaster" tint="#fff" />
      ) : (
        <meshStandardMaterial color={color} />
      )}
    </RoundedBox>
  );
}

function Furniture({ p }: { p: Plan }) {
  const litBeds = p.rooms.filter((r) => /bed/i.test(r.name)).slice(0, 2);
  const doors = p.doors.map((d) => ({
    center: doorCenter(p, d),
    wall: p.walls.find((w) => w.id === d.wall)!,
    width: d.width,
  }));
  return (
    <>
      {p.rooms.map((r) => {
        const { x, y, u, v } = bounds(r.polygon),
          w = u - x,
          h = v - y;
        if (
          r.corridor ||
          r.polygon.length !== 4 ||
          !r.polygon.every(
            ([a, b]) => (a === x || a === u) && (b === y || b === v),
          )
        )
          return null;
        const free = (a: number, b: number, c: number, d: number) =>
          !doors.some(({ center: [i, j], wall, width }) => {
            const angle = Math.atan2(
              wall.b[1] - wall.a[1],
              wall.b[0] - wall.a[0],
            );
            const rx = (Math.abs(Math.cos(angle)) * width) / 2 + 0.32,
              rz = (Math.abs(Math.sin(angle)) * width) / 2 + 0.32;
            return (
              i + rx > a + x &&
              i - rx < c + x &&
              j + rz > b + y &&
              j - rz < d + y
            );
          });
        let set;
        if (
          /living|lounge/i.test(r.name) &&
          w > 3.55 &&
          h > 3.18 &&
          free(0, h / 2 - 1.28, 1.31, h / 2 + 1.28)
        ) {
          set = (
            <group position-z={h / 2 - 1.87}>
              {block(0.49, 0.55, Math.min(w - 0.83, 3.15), 2.73, 0.02, "rug")}
              <Shadow
                position={[0.82, 0.026, 1.87]}
                scale={[2.3, 4.5, 1]}
                opacity={0.68}
              />
              <Suspense fallback={null}>
                <group position={[0.84, 0.022, 1.87]} rotation-y={Math.PI / 2}>
                  <Decor name="linen" />
                </group>
              </Suspense>
              <Shadow
                position={[2.08, 0.026, 1.87]}
                scale={[1.3, 2.1, 1]}
                opacity={0.52}
              />
              {[1.37, 2.26].map((z) => (
                <group key={z}>{block(1.84, z, 0.47, 0.083, 0.35, oak)}</group>
              ))}
              {block(1.74, 1.24, 0.68, 1.28, 0.068, oak, 0.35)}
              <Plant x={2.08} y={0.42} z={1.69} s={0.31} />
              {block(1.86, 2.09, 0.4, 0.27, 0.046, "#956031", 0.42)}
              {block(1.89, 2.1, 0.37, 0.25, 0.03, "#fff7df", 0.466)}
              {w > 4.05 && free(w - 0.57, h / 2 - 1.55, w, h / 2 + 0.26) && (
                <>
                  {block(w - 0.52, 0.34, 0.4, 1.78, 0.45, oak, 0.09)}
                  {block(w - 0.32, 0.44, 0.061, 1.58, 0.9, "#212027", 0.54)}
                  {[0.37, 0.95, 1.53].map((z) => (
                    <group key={z}>
                      {block(w - 0.54, z, 0.02, 0.56, 0.398, oak, 0.115)}
                    </group>
                  ))}
                </>
              )}
              {h >= 3.9 && free(0, h / 2 - 1.87, 0.96, h / 2 - 0.95) && (
                <Suspense fallback={null}>
                  <group position={[0.55, 0, 0.43]} scale={1.46}>
                    <Decor name="potted_plant_02" />
                  </group>
                </Suspense>
              )}
            </group>
          );
        } else if (
          /bed/i.test(r.name) &&
          w > 2.25 &&
          h > 2.88 &&
          free(w / 2 - 1, 0, w / 2 + 1, 2.54) &&
          free(0.12, 0, w - 0.12, 0.98)
        ) {
          const scale = Math.min(1, (w - 0.25) / 3.12);
          set = (
            <group
              position={[w / 2 - 0.92 * scale, 0, 0.35]}
              scale={[scale, 1, 1]}
            >
              {block(-0.46, 0.14, 2.76, 2.36, 0.022, "rug")}
              <Shadow
                position={[0.92, 0.029, 1.14]}
                scale={[3.65, 3.47, 1]}
                opacity={0.2}
              />
              <BedExtras lit={litBeds.includes(r)} />
              {y === 0 &&
                p.walls.some(
                  (wall) =>
                    wall.a[1] === 0 &&
                    wall.b[1] === 0 &&
                    Math.min(wall.a[0], wall.b[0]) <= x + w * 0.75 &&
                    Math.max(wall.a[0], wall.b[0]) >= x + w * 0.75,
                ) && (
                  <group position={[1.85, 1.625, -0.263]}>
                    {block(
                      -0.264,
                      -0.015,
                      0.528,
                      0.034,
                      0.755,
                      "#704d30",
                      -0.377,
                    )}
                    <mesh position-z={0.023}>
                      <planeGeometry args={[0.487, 0.715]} />
                      <meshStandardMaterial map={print} />
                    </mesh>
                  </group>
                )}
              {block(0, 0, 1.84, 2.12, 0.33, oak)}

              {block(0, 0, 1.84, 2.12, 0.23, linen, 0.33)}
              <RoundedBox
                args={[1.96, 0.22, 1.56]}
                radius={0.106}
                position={[0.92, 0.557, 1.39]}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial
                  map={weave}
                  bumpMap={weave}
                  bumpScale={0.006}
                  color="#929d90"
                  roughness={1}
                />
              </RoundedBox>
              <RoundedBox
                args={[1.94, 0.15, 0.27]}
                radius={0.072}
                position={[0.92, 0.646, 0.73]}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial
                  map={weave}
                  bumpMap={weave}
                  bumpScale={0.006}
                  color="#c8cebb"
                />
              </RoundedBox>
              {[0.1, 0.98].map((u) => (
                <group key={u}>
                  <RoundedBox
                    args={[0.84, 0.255, 0.51]}
                    radius={0.126}
                    position={[u + 0.38, 0.704, 0.332]}
                    rotation-x={0.38}
                    castShadow
                    receiveShadow
                  >
                    <meshStandardMaterial
                      map={weave}
                      bumpMap={weave}
                      bumpScale={0.006}
                      color="#fff8ea"
                    />
                  </RoundedBox>
                </group>
              ))}
              {[-0.64, 1.94].map((u) => (
                <group key={u}>
                  {block(u, 0, 0.54, 0.54, 0.49, oak)}
                  {[0.05, 0.265].map((k) => (
                    <group key={k}>
                      {block(u + 0.02, 0.54, 0.5, 0.018, 0.198, oak, k)}
                      {block(
                        u + 0.204,
                        0.563,
                        0.14,
                        0.022,
                        0.014,
                        "#62462a",
                        k + 0.12,
                      )}
                    </group>
                  ))}
                </group>
              ))}
            </group>
          );
        } else if (
          /kitchen|utility/i.test(r.name) &&
          h >= 2 &&
          w >= 2.08 &&
          free(0, 0, 0.74, h)
        ) {
          set = <Kitchen w={w} h={h} corner={free(0.7, h - 0.78, w, h)} />;
        } else if (
          /bath|shower|toilet|wc/i.test(r.name) &&
          w > 1.65 &&
          h > 1.55
        ) {
          set = (
            <Bath
              w={w}
              h={h}
              shower={w > 2.36 && h > 2.17 && free(w - 1.26, 0, w, 1.27)}
              vanity={free(w / 2 - 0.53, h - 0.76, w / 2 + 0.53, h)}
              wc={w > 2.8 && free(w - 0.89, h - 0.88, w, h)}
            />
          );
        }
        return set ? (
          <group key={r.id} position={[x, 0, y]}>
            {set}
          </group>
        ) : null;
      })}
    </>
  );
}
export default memo(Furniture);
function Plant({
  x,
  z,
  y = 0,
  s = 1,
}: {
  x: number;
  z: number;
  y?: number;
  s?: number;
}) {
  return (
    <group position={[x, y, z]} scale={s}>
      <mesh castShadow position-y={0.18}>
        <cylinderGeometry args={[0.19, 0.125, 0.36, 20]} />
        <meshStandardMaterial color="#eee1c9" />
      </mesh>
      <mesh position-y={0.358}>
        <cylinderGeometry args={[0.172, 0.172, 0.01, 18]} />
        <meshStandardMaterial color="#604431" />
      </mesh>
      {Array.from({ length: 14 }, (_, i) => (
        <group key={i} rotation-y={i * 2.4}>
          <mesh
            position={[0.11, 0.55 + (i % 5) * 0.065, 0]}
            rotation-z={-0.39 - (i % 3) * 0.31}
            scale={[0.078, 0.27, 0.055]}
            castShadow
          >
            <sphereGeometry args={[1, 10, 7]} />
            <meshStandardMaterial
              color={["#497240", "#6b9347", "#345c43"][i % 3]}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
function BedExtras({ lit }: { lit: boolean }) {
  return (
    <>
      {block(-0.02, -0.085, 1.9, 0.07, 1.01, "#936241")}
      {block(0, 1.69, 1.84, 0.32, 0.04, "#e3c397", 0.68)}
      {[0.02, 1.72].map((x) => (
        <group key={x}>
          {block(x, 1.69, 0.05, 0.32, 0.01, "#fff2d6", 0.722)}
        </group>
      ))}
      {[-0.38, 2.21].map((x) => (
        <group key={x} position={[x, 0.49, 0.23]}>
          <mesh position-y={0.14}>
            <cylinderGeometry args={[0.023, 0.05, 0.28, 16]} />
            <meshStandardMaterial color="#9d7046" />
          </mesh>
          {lit && (
            <pointLight
              position={[0, 0.4, -0.12]}
              color="#ffcb88"
              intensity={1.22}
              distance={1.56}
            />
          )}
          <mesh position-y={0.32}>
            <cylinderGeometry args={[0.105, 0.162, 0.19, 20]} />
            <meshStandardMaterial
              color="#ffebca"
              emissive="#ffcf82"
              emissiveIntensity={0.62}
            />
          </mesh>
        </group>
      ))}
    </>
  );
}

type Point = [number, number, number];
function Chrome({ points, r = 0.014 }: { points: Point[]; r?: number }) {
  const line = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  return (
    <mesh>
      <tubeGeometry args={[line, points.length * 5, r, 8, false]} />
      <meshStandardMaterial color="#938674" metalness={0.44} roughness={0.24} />
    </mesh>
  );
}
function Tap() {
  return (
    <>
      <Chrome
        points={[
          [0, 0, 0],
          [0, 0.27, 0],
          [0.034, 0.34, 0],
          [0.15, 0.34, 0],
          [0.19, 0.25, 0],
        ]}
      />
      <Chrome
        r={0.03}
        points={[
          [0, 0, 0],
          [0, 0.12, 0],
        ]}
      />
      <Chrome
        r={0.01}
        points={[
          [0, 0.067, 0],
          [0, 0.07, 0.05],
          [0, 0.18, 0.05],
        ]}
      />
    </>
  );
}
function Kitchen({ w, h, corner }: { w: number; h: number; corner: boolean }) {
  const run = Math.min(w - 0.28, 2.74),
    z = h / 2 - 0.15,
    n = Math.round((h - 0.22) / 0.6),
    d = (h - 0.22) / n;
  return (
    <>
      {block(0.13, 0.11, 0.52, h - 0.22, 0.66, oak)}
      {Array.from({ length: n }, (_, i) => (
        <group key={i}>
          {block(0.648, 0.11 + i * d, 0.063, d - 0.012, 0.736, oak, 0.085)}
          {block(
            0.714,
            0.11 + i * d + d * 0.32,
            0.033,
            d * 0.36,
            0.016,
            "#6c5035",
            0.735,
          )}
        </group>
      ))}
      {block(0.11, 0.096, 0.604, z - 0.416, 0.048, "quartz", 0.82)}
      {block(0.11, z + 0.32, 0.604, h - z - 0.417, 0.048, "quartz", 0.82)}
      {block(0.11, z - 0.32, 0.138, 0.64, 0.048, "quartz", 0.82)}
      {block(0.633, z - 0.32, 0.081, 0.64, 0.048, "quartz", 0.82)}
      {block(0.232, z - 0.339, 0.416, 0.678, 0.019, "#6a6258", 0.665)}
      {[0.234, 0.633].map((x) => (
        <group key={x}>
          {block(x, z - 0.34, 0.016, 0.68, 0.19, "#9e998f", 0.686)}
        </group>
      ))}
      {[-0.333, 0, 0.316].map((b) => (
        <group key={b}>
          {block(0.245, z + b, 0.39, 0.017, 0.19, "#87847e", 0.686)}
        </group>
      ))}
      <group position={[0.168, 0.87, z]}>
        <Tap />
      </group>
      <Plant x={0.407} z={0.353} y={0.87} s={0.445} />
      {corner && (
        <>
          {block(0.709, h - 0.68, run - 0.709, 0.56, 0.82, oak)}
          {block(0.71, h - 0.728, run - 0.7, 0.637, 0.048, "quartz", 0.82)}
          {[0, 1, 2].map((i) => {
            const step = (run - 0.72) / 3,
              x = 0.721 + i * step;
            return (
              <group key={i}>
                {block(x, h - 0.7, step - 0.009, 0.039, 0.74, oak, 0.08)}
                {block(
                  x + step * 0.32,
                  h - 0.72,
                  step * 0.36,
                  0.023,
                  0.014,
                  "#705030",
                  0.724,
                )}
              </group>
            );
          })}
          {block(0.856, h - 0.662, 0.86, 0.48, 0.014, "#312d2d", 0.87)}
          {[1.06, 1.51].flatMap((x) =>
            [0.31, 0.54].map((b) => (
              <mesh
                key={x + b}
                position={[x, 0.886, h - b]}
                rotation-x={-Math.PI / 2}
              >
                <ringGeometry args={[0.08, 0.087, 32]} />
                <meshBasicMaterial color="#bcb9b7" />
              </mesh>
            )),
          )}
        </>
      )}
    </>
  );
}
function Bath({
  w,
  h,
  shower,
  vanity,
  wc,
}: {
  w: number;
  h: number;
  shower: boolean;
  vanity: boolean;
  wc: boolean;
}) {
  return (
    <>
      {shower && (
        <group position={[w - 1.25, 0, 0.136]}>
          <mesh receiveShadow position={[0.555, 0.793, -0.035]}>
            <boxGeometry args={[1.12, 1.42, 0.04]} />
            <Surface type="stone" tint="#e5eeff" />
          </mesh>
          {[0.36, 0.725, 1.09].map((y) => (
            <group key={y}>
              {block(0, -0.013, 1.115, 0.005, 0.007, "#f1eee4", y)}
            </group>
          ))}
          {[0.366, 0.744].map((x) => (
            <group key={x}>
              {block(x, -0.012, 0.006, 0.005, 1.41, "#f1eee4", 0.09)}
            </group>
          ))}
          {block(0, 0, 1.11, 1.11, 0.093, linen)}
          {block(0.066, 0.066, 0.978, 0.978, 0.008, "#e2dad1", 0.092)}
          {block(0.88, 0.12, 0.09, 0.09, 0.012, "#706d69", 0.099)}
          {[
            [0, 0.55, 0.016, 1.09],
            [0.21, 1.09, 0.42, 0.016],
          ].map(([x, z, a, b]) => (
            <group key={x} position={[x, 0, z]}>
              <mesh position-y={0.786}>
                <boxGeometry args={[a, 1.384, b]} />
                <meshPhysicalMaterial
                  color="#95bcc0"
                  roughness={0.096}
                  transparent
                  opacity={0.226}
                  depthWrite={false}
                />
              </mesh>
              {[0.099, 1.48].map((y) => (
                <mesh key={y} position-y={y}>
                  <boxGeometry args={[a, 0.016, b]} />
                  <meshStandardMaterial color="#44615f" />
                </mesh>
              ))}
            </group>
          ))}
          {[0, 1.09].map((z) => (
            <Chrome
              key={z}
              r={0.009}
              points={[
                [0, 0.1, z],
                [0, 1.48, z],
              ]}
            />
          ))}
          <Chrome
            points={[
              [0.68, 0.55, 0.024],
              [0.68, 1.42, 0.024],
              [0.68, 1.48, 0.09],
              [0.68, 1.48, 0.36],
              [0.68, 1.416, 0.36],
            ]}
          />
          {block(0.555, 0.235, 0.25, 0.25, 0.024, "#99938e", 1.39)}
          <Chrome
            r={0.026}
            points={[
              [0.5, 0.635, 0.053],
              [0.85, 0.635, 0.053],
            ]}
          />
          <Chrome
            r={0.009}
            points={[
              [0.77, 0.637, 0.055],
              [0.84, 0.297, 0.1],
              [0.954, 0.337, 0.083],
              [0.87, 1.08, 0.063],
            ]}
          />
        </group>
      )}
      {vanity && (
        <group position={[Math.max(0.16, w * 0.46 - 0.5), 0, h - 0.728]}>
          {block(0.04, 0.034, 0.919, 0.55, 0.734, oak)}
          {block(0, 0, 1, 0.609, 0.074, "quartz", 0.734)}
          <mesh
            position={[0.46, 0.923, 0.29]}
            scale={[0.283, 0.125, 0.19]}
            rotation-x={Math.PI}
          >
            <sphereGeometry
              args={[1, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2]}
            />
            <meshStandardMaterial side={2} color="#fff9ef" />
          </mesh>
          <group
            position={[0.46, 0.81, 0.536]}
            rotation-y={Math.PI / 2}
            scale={0.74}
          >
            <Tap />
          </group>
          {[0.822, 0.911].map((x) => (
            <group key={x}>
              {block(x, 0.265, 0.063, 0.066, 0.143, "#978554", 0.81)}
              {block(x + 0.017, 0.28, 0.031, 0.034, 0.034, "#483727", 0.953)}
            </group>
          ))}
        </group>
      )}
      {wc && (
        <group position={[w - 0.823, 0, h - 0.766]}>
          {block(0.52, 0.033, 0.164, 0.48, 0.756, linen)}
          {block(0.095, 0.088, 0.49, 0.37, 0.394, linen)}
          <RoundedBox
            args={[0.57, 0.107, 0.425]}
            radius={0.052}
            position={[0.258, 0.418, 0.272]}
            castShadow
          >
            <meshStandardMaterial color="white" />
          </RoundedBox>
        </group>
      )}
    </>
  );
}
