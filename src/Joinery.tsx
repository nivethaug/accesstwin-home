import { garden, weave } from "./Textiles";
import { bounds } from "./navigation";
import { type Plan, type P, at, length, pieces } from "./model";
import { Surface } from "./Surfaces";
import { useMemo } from "react";
import {
  Float32BufferAttribute,
  DataTexture,
  LinearFilter,
  DoubleSide,
  PlaneGeometry,
} from "three";

// Soft contact band follows each solid wall span, stopping at door openings.
const pixels = new Uint8Array(64 * 4);
for (let i = 0; i < 64; i++)
  pixels[4 * i + 3] = Math.round(
    42 * Math.exp(-Math.max(0, Math.abs(i - 31.5) - 5) * 0.17),
  );
const band = new DataTexture(pixels, 1, 64);
band.magFilter = LinearFilter;
band.needsUpdate = true;
function Part({
  p,
  size,
  tint,
  finish,
}: {
  p: [number, number, number];
  size: [number, number, number];
  tint?: string;
  finish?: "veneer" | "plaster" | "stone";
}) {
  return (
    <mesh castShadow receiveShadow position={p}>
      <boxGeometry args={size} />
      {finish ? (
        <Surface type={finish} tint={tint} />
      ) : (
        <meshStandardMaterial color={tint ?? "#eee6d8"} roughness={0.63} />
      )}
    </mesh>
  );
}
function Drape({ x, h }: { x: number; h: number }) {
  const geometry = useMemo(() => {
    const g = new PlaneGeometry(0.44, h, 48, 6);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const u = a.getX(i),
        v = a.getY(i);
      a.setXYZ(
        i,
        u * (1 - v * 0.13),
        v,
        0.069 * Math.cos(u * 72) + 0.008 * Math.sin(v * 6 + u * 17),
      );
    }
    const colors = [];
    for (let i = 0; i < a.count; i++) {
      const v =
        0.74 + 0.25 * Math.cos((a.getX(i) / (1 - a.getY(i) * 0.13)) * 72);
      colors.push(v, v, v);
    }
    g.setAttribute("color", new Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [h]);
  return (
    <mesh
      geometry={geometry}
      position={[x, h / 2 + 0.05, 0.17]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial
        vertexColors
        map={weave}
        bumpMap={weave}
        bumpScale={0.006}
        color="#f2d9bc"
        roughness={0.95}
        side={DoubleSide}
      />
    </mesh>
  );
}
function WindowUnit({ w, h }: { w: number; h: number }) {
  const sill = 0.74,
    top = Math.min(2.24, h - 0.12),
    span = top - sill;
  return (
    <>
      <Part p={[0, sill / 2, 0]} size={[w, sill, 0.13]} finish="plaster" />
      <Part
        p={[0, (h + top) / 2, 0]}
        size={[w, h - top, 0.13]}
        finish="plaster"
      />
      <Part p={[0, sill, 0.026]} size={[w + 0.1, 0.052, 0.23]} finish="stone" />
      {[-w / 2, 0, w / 2].map((x) => (
        <Part
          key={x}
          p={[x, (top + sill) / 2, 0]}
          size={[0.041, span, 0.085]}
          tint="#494640"
        />
      ))}
      {[top, sill + 0.035].map((y) => (
        <Part key={y} p={[0, y, 0]} size={[w, 0.047, 0.086]} tint="#494640" />
      ))}
      <mesh position={[0, (top + sill) / 2, -0.036]}>
        <planeGeometry args={[w, span]} />
        <meshBasicMaterial map={garden} toneMapped={false} />
      </mesh>
      <mesh position={[0, (top + sill) / 2, 0]}>
        <boxGeometry args={[w, span, 0.012]} />
        <meshPhysicalMaterial
          color="#cde2ee"
          transparent
          opacity={0.12}
          roughness={0.11}
          metalness={0.12}
          clearcoat={1}
          depthWrite={false}
        />
      </mesh>
      <Part
        p={[0, top + 0.04, 0.121]}
        size={[w + 0.48, 0.028, 0.038]}
        tint="#554a42"
      />
      {[-1, 1].map((k) => (
        <Drape key={k} x={k * (w / 2 + 0.029)} h={top} />
      ))}
    </>
  );
}
function Panel({
  a,
  b,
  height: h,
  opening,
}: {
  a: P;
  b: P;
  height: number;
  opening?: [number, number];
}) {
  const w = length(a, b);
  function segment(lo: number, hi: number) {
    if (hi - lo < 0.001) return null;
    return (
      <group position-x={(hi + lo) / 2}>
        <Part p={[0, h / 2, 0]} size={[hi - lo, h, 0.13]} finish="plaster" />
        <Part p={[0, 0.049, 0]} size={[hi - lo, 0.098, 0.151]} tint="#e4d8c9" />
      </group>
    );
  }
  return (
    <group
      position={[a[0], 0, a[1]]}
      rotation={[0, -Math.atan2(b[1] - a[1], b[0] - a[0]), 0]}
    >
      <mesh position={[w / 2, 0.01, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w, 0.9]} />
        <meshBasicMaterial transparent depthWrite={false} map={band} />
      </mesh>
      {opening ? (
        <>
          {segment(0, opening[0])}
          <group position-x={opening[0] + opening[1] / 2}>
            <group rotation-y={a[0] === 0 && b[0] === 0 ? Math.PI : 0}>
              <WindowUnit w={opening[1]} h={h} />
            </group>
          </group>
          {segment(opening[0] + opening[1], w)}
        </>
      ) : (
        segment(0, w)
      )}
      <Part p={[w / 2, h, 0]} size={[w + 0.006, 0.023, 0.144]} tint="#675f59" />
    </group>
  );
}
function DoorLeaf({ w, h }: { w: number; h: number }) {
  return (
    <group rotation={[0, Math.PI / 2, 0]}>
      <Part
        p={[w / 2, h / 2, 0]}
        size={[w - 0.02, h - 0.02, 0.044]}
        finish="veneer"
      />
      {[-1, 1].map((side) => (
        <group key={side} position-z={side * 0.027}>
          {[0.12, h - 0.12].map((y) => (
            <Part
              key={y}
              p={[w / 2, y, 0]}
              size={[w * 0.8, 0.012, 0.011]}
              tint="#73503a"
            />
          ))}
          <mesh
            position={[w - 0.097, Math.min(0.87, h - 0.2), 0]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <cylinderGeometry args={[0.044, 0.044, 0.058, 18]} />
            <meshStandardMaterial color="#a58b63" metalness={0.4} />
          </mesh>
          <Part
            p={[w - 0.149, Math.min(0.87, h - 0.2), side * 0.038]}
            size={[0.155, 0.025, 0.03]}
            tint="#61503f"
          />
        </group>
      ))}
    </group>
  );
}

export function Joinery({
  spans,
  p,
  cut,
  staged,
  sample,
  overview,
}: {
  p: Plan;
  cut: boolean;
  staged: boolean;
  sample: boolean;
  overview: boolean;
  spans?: ReturnType<typeof pieces>;
}) {
  const high = staged && overview;
  return (
    <>
      {(spans ?? pieces(p)).map(({ a, b }, i) => {
        const north = a[1] === 0 && b[1] === 0,
          west = a[0] === 0 && b[0] === 0;
        const height = !cut
          ? 2.7
          : high && (north || west)
            ? 2.45
            : high && a[0] !== p.w && a[1] !== p.h
              ? 1.16
              : 0.92;
        if (!staged || !sample || height < 1.9 || !(north || west))
          return <Panel key={i} a={a} b={b} height={height} />;
        const along = west ? 1 : 0;
        const allowed = p.rooms
          .flatMap((r) => {
            const { x, y, u, v } = bounds(r.polygon);
            if ((west ? x : y) > 0.02 || !/living|bed|lounge/i.test(r.name))
              return [];
            const lo = Math.max(a[along], west ? y : x),
              hi = Math.min(b[along], west ? v : u);
            if (hi - lo < 2.2) return [];
            const width = Math.min(
              2.4,
              (hi - lo) * (/bed/i.test(r.name) ? 0.29 : 0.5),
            );
            return [
              [
                lo + (hi - lo - width) * (/bed/i.test(r.name) ? 0.17 : 0.5),
                width,
              ],
            ];
          })
          .sort((a, b) => a[0] - b[0])
          .filter(
            ([start], j, all) =>
              !j || start > all[j - 1][0] + all[j - 1][1] + 0.44,
          );
        if (!allowed.length)
          return <Panel key={i} a={a} b={b} height={height} />;
        return (
          <group key={i}>
            {allowed.map(([start, width], j) => {
              const from = j ? start - 0.35 : a[along],
                to =
                  j + 1 < allowed.length ? allowed[j + 1][0] - 0.35 : b[along];
              return (
                <Panel
                  key={j}
                  a={west ? [0, from] : [from, 0]}
                  b={west ? [0, to] : [to, 0]}
                  height={height}
                  opening={[start - from, width]}
                />
              );
            })}
          </group>
        );
      })}
      {p.doors.map((d) => {
        const w = p.walls.find((x) => x.id === d.wall)!,
          a = at(w, d.start),
          width = d.width;
        const height = cut ? (high && d.id !== p.entrance ? 1.31 : 0.94) : 2.02;
        return (
          <group
            key={d.id}
            position={[a[0], 0, a[1]]}
            rotation={[0, -Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]), 0]}
          >
            {[-0.0375, width + 0.0375].map((x) => (
              <Part
                key={x}
                p={[x, height / 2, 0]}
                size={[0.075, height + 0.004, 0.18]}
                finish="veneer"
              />
            ))}
            <Part
              p={[width / 2, 0.009, 0]}
              size={[width, 0.012, 0.16]}
              finish="veneer"
            />
            {!cut && (
              <>
                <Part
                  p={[width / 2, 2.36, 0]}
                  size={[width, 0.68, 0.13]}
                  finish="plaster"
                />
                <Part
                  p={[width / 2, 2.06, 0]}
                  size={[width + 0.14, 0.08, 0.18]}
                  finish="veneer"
                />
              </>
            )}
            {staged && d.id !== p.entrance && width > 0.7 && width < 1.6 && (
              <group
                position-x={
                  p.rooms.some((r) => {
                    const box = bounds(r.polygon);
                    return (
                      /bed/i.test(r.name) &&
                      w.a[0] === w.b[0] &&
                      Math.abs(box.x - a[0]) < 0.01 &&
                      a[1] >= box.y &&
                      a[1] < box.y + 2.5
                    );
                  })
                    ? width + 0.026
                    : -0.026
                }
              >
                <DoorLeaf w={width} h={height} />
              </group>
            )}
          </group>
        );
      })}
    </>
  );
}
