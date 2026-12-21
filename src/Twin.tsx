import { Interior } from "./Occlusion";
import { useMemo } from "react";
import { routeMap, standard, type Chair } from "./navigation";
import "./simulation.css";
import { Frame, Finishes } from "./Finishes";
import { ContactShadows } from "@react-three/drei";
import Rider, { Preview, type Ride } from "./Rider";
import Furniture from "./Furniture";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Plan, pieces } from "./model";
import { Joinery } from "./Joinery";
export default function Twin({
  plan: p,
  cut,
  uploaded,
  ride,
  furnished = !ride,
  chair = standard,
  destination,
  navigation,
  spans,
}: {
  plan: Plan;
  cut: boolean;
  uploaded: boolean;
  ride?: Ride;
  furnished?: boolean;
  chair?: Chair;
  destination?: string;
  navigation?: ReturnType<typeof routeMap>;
  spans?: ReturnType<typeof pieces>;
}) {
  const high = furnished && (!ride || ride.view === "Isometric");
  const driving = !!ride;
  const preview = useMemo(
    () =>
      driving
        ? undefined
        : {
            nav: navigation ?? routeMap(p, chair, uploaded),
            chair,
            view: "Isometric",
          },
    [driving, p, chair, uploaded, navigation],
  );
  const size = Math.max(p.w, p.h, 3);
  const framing =
    ride && innerWidth < 760
      ? Math.max(1, Math.min(1.8, ((innerHeight - 110) / innerWidth) * 0.88))
      : 1;
  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      dpr={[1, 1.65]}
      camera={{
        position: [
          size * 0.7 * framing,
          size * 1.14 * framing,
          size * 1.12 * framing,
        ],
        fov: !ride || ride.view === "Isometric" ? 33 : 45,
        far: 1000,
      }}
    >
      <Frame
        p={p}
        view={ride?.view ?? "Isometric"}
        cut={cut}
        high={high}
        driving={driving}
      />
      <hemisphereLight intensity={1.61} groundColor="#dbd2c4" color="#fff6ef" />
      <ambientLight intensity={0.41} />
      <directionalLight position={[4, 4, 5]} intensity={0.84} color="#e7efff" />
      {high && !uploaded && (
        <pointLight
          position={[-p.w * 0.24, 2.3, -p.h * 0.39]}
          color="#fff6e5"
          intensity={4.7}
          distance={5.6}
        />
      )}
      <ContactShadows
        position={[0, -0.167, 0]}
        scale={size * 1.65}
        opacity={0.79}
        blur={3.3}
        far={2}
        resolution={512}
        frames={1}
        color="#282933"
      />
      <directionalLight
        position={[-2, 10, -3.7]}
        color="#fff1d8"
        shadow-radius={5}
        shadow-normalBias={0.012}
        intensity={2.24}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-size * 0.79}
        shadow-camera-right={size * 0.79}
        shadow-camera-top={size * 0.79}
        shadow-camera-bottom={-size * 0.79}
        shadow-bias={-0.0003}
      />
      <group position={[-p.w / 2, 0, -p.h / 2]}>
        <mesh receiveShadow position={[p.w / 2, -0.075, p.h / 2]}>
          <boxGeometry args={[p.w + 0.14, 0.15, p.h + 0.14]} />
          <meshStandardMaterial color="#cebda7" />
        </mesh>
        <Joinery
          spans={spans}
          p={p}
          cut={cut}
          staged={!ride || furnished}
          sample={!uploaded}
          overview={!ride || ride.view === "Isometric"}
        />
        {preview && cut && (
          <Preview {...preview} destination={destination || p.rooms[0]?.id} />
        )}
        <Finishes
          p={p}
          ride={ride ?? (cut ? preview : undefined)}
          furnished={furnished}
        />
        {(!ride || furnished) && (!uploaded || p.rooms.length > 0) && (
          <Interior p={p}>
            <Furniture p={p} />
          </Interior>
        )}
        {p.obstacles
          ?.filter((o) => o.verified)
          .map(({ a, b, id }) => (
            <mesh
              key={id}
              castShadow
              position={[(a[0] + b[0]) / 2, 0.45, (a[1] + b[1]) / 2]}
            >
              <boxGeometry
                args={[Math.abs(a[0] - b[0]), 0.9, Math.abs(a[1] - b[1])]}
              />
              <meshStandardMaterial color="#ba7553" />
            </mesh>
          ))}
        {ride && <Rider ride={ride} plan={p} />}
      </group>
      {(!ride || ride.view === "Isometric") && (
        <OrbitControls
          target={[0, !cut ? 1.35 : high ? 1.2 : 0.46, 0]}
          makeDefault
          maxPolarAngle={Math.PI / 2 - 0.02}
        />
      )}
    </Canvas>
  );
}
