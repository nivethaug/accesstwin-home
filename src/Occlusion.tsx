import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Box3, CanvasTexture, Group, Mesh, MeshBasicMaterial } from "three";
import { pieces, type Plan } from "./model";

// Project the lower parts of static furnishings and wall spans once per layout.
// Keep moving objects and route graphics out of the occlusion texture.
export function Interior({ p, children }: { p: Plan; children: ReactNode }) {
  const objects = useRef<Group>(null),
    shade = useRef<MeshBasicMaterial>(null);
  useLayoutEffect(() => {
    const group = objects.current,
      mat = shade.current;
    if (!group || !mat) return;
    const c = document.createElement("canvas"),
      scale = Math.min(110, 1024 / Math.max(p.w, p.h));
    c.width = Math.ceil(scale * p.w);
    c.height = Math.ceil(scale * p.h);
    const ctx = c.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.lineWidth = 0.143;
    ctx.strokeStyle = "#321907";
    ctx.fillStyle = "#2b190d";
    const box = new Box3();
    group.updateWorldMatrix(true, true);
    const inverse = group.matrixWorld.clone().invert();
    const shapes: Box3[] = [];
    group.traverse((o) => {
      if (!(o instanceof Mesh) || !o.castShadow) return;
      const g = o.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      box.copy(g.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(inverse);
      if (
        box.min.y > 0.16 ||
        box.max.y < 0.045 ||
        box.max.x - box.min.x < 0.05 ||
        box.max.z - box.min.z < 0.05
      )
        return;
      shapes.push(box.clone());
    });
    for (const [blur, alpha] of [
      [0.16, 0.31],
      [0.046, 0.37],
    ]) {
      ctx.filter = "blur(" + blur * scale + "px)";
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (const { a, b } of pieces(p)) {
        ctx.moveTo(...a);
        ctx.lineTo(...b);
      }
      ctx.stroke();
      ctx.beginPath();
      for (const { min, max } of shapes)
        ctx.rect(min.x, min.z, max.x - min.x, max.z - min.z);
      ctx.fill();
    }
    const map = new CanvasTexture(c);
    mat.map = map;
    mat.needsUpdate = true;
    return () => {
      mat.map = null;
      map.dispose();
    };
  }, [p]);
  return (
    <>
      <group ref={objects}>{children}</group>
      <mesh rotation-x={-Math.PI / 2} position={[p.w / 2, 0.027, p.h / 2]}>
        <planeGeometry args={[p.w, p.h]} />
        <meshBasicMaterial ref={shade} transparent depthWrite={false} />
      </mesh>
    </>
  );
}
