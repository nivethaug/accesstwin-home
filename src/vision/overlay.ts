import { at, pieces, type Plan, type P } from "../model";
export type Raster = { width: number; height: number; data: Uint8ClampedArray };
export async function raster(image: string) {
  const img = new Image();
  img.src = image;
  await img.decode();
  const c = document.createElement("canvas"),
    k = Math.min(1, 768 / Math.max(img.width, img.height));
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}
export function overlay(img: ImageData, p: Plan) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d")!;
  g.putImageData(img, 0, 0);
  function line(path: P[], color: string, width: number, close = false) {
    g.beginPath();
    for (const [x, y] of path)
      g.lineTo((x * c.width) / p.w, (y * c.height) / p.h);
    if (close) g.closePath();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  }
  for (const r of p.rooms) line(r.polygon, "#18b259", 1, true);
  for (const wall of pieces(p)) line([wall.a, wall.b], "#008bff", 2);
  for (const d of p.doors) {
    const w = p.walls.find((t) => t.id === d.wall)!;
    line([at(w, d.start), at(w, d.start + d.width)], "#ff5520", 3);
  }
  return c.toDataURL();
}
// Pixel support is a ranking heuristic, never the benchmark or a measurement.
export function inspect(img: Raster, p: Plan) {
  const { width: w, height: h, data } = img;
  const dark = new Uint8Array(w * h),
    covered = new Uint8Array(w * h);
  let ink = 0,
    hits = 0,
    samples = 0,
    explained = 0;
  for (let i = 0; i < dark.length; i++)
    if (
      data[4 * i + 3] > 145 &&
      data[4 * i] + data[4 * i + 1] + data[4 * i + 2] < 410
    ) {
      dark[i] = 1;
      ink++;
    }
  const radius = Math.max(1, Math.round(Math.max(w, h) / 180));
  const weak = new Set<string>();
  function support(a: P, b: P, mark: boolean) {
    const x = (a[0] * w) / p.w,
      y = (a[1] * h) / p.h,
      dx = ((b[0] - a[0]) * w) / p.w,
      dy = ((b[1] - a[1]) * h) / p.h;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    let found = 0;
    for (let i = 0; i < n; i++) {
      const u = Math.floor(x + (dx * (i + 0.5)) / n),
        v = Math.floor(y + (dy * (i + 0.5)) / n);
      let ok = false;
      for (
        let j = Math.max(0, v - radius);
        j <= Math.min(h - 1, v + radius);
        j++
      )
        for (
          let k = Math.max(0, u - radius);
          k <= Math.min(w - 1, u + radius);
          k++
        ) {
          const index = j * w + k;
          if (!dark[index]) continue;
          ok = true;
          if (mark && !covered[index]) {
            covered[index] = 1;
            explained++;
          }
        }
      if (ok) found++;
    }
    if (mark) {
      hits += found;
      samples += n;
    }
    return found / n;
  }
  for (const s of pieces(p)) support(s.a, s.b, true);
  for (const t of p.walls) if (support(t.a, t.b, false) < 0.55) weak.add(t.id);
  let gap = 0,
    edge = 0;
  for (const d of p.doors) {
    const t = p.walls.find((t) => t.id === d.wall)!;
    gap += 1 - support(at(t, d.start), at(t, d.start + d.width), false);
  }
  for (const r of p.rooms)
    for (const [i, a] of r.polygon.entries())
      edge +=
        support(a, r.polygon[(i + 1) % r.polygon.length], false) /
        r.polygon.length;
  const precision = hits / Math.max(1, samples),
    coverage = explained / Math.max(1, ink);
  const score =
    (0.84 * 2 * precision * coverage) / Math.max(1e-9, precision + coverage) +
    (0.08 * gap) / Math.max(1, p.doors.length) +
    (0.08 * edge) / Math.max(1, p.rooms.length);
  return {
    score,
    wallFit: (2 * precision * coverage) / Math.max(1e-9, precision + coverage),
    fingerprint: JSON.stringify([
      p.walls.map((s) => [s.a, s.b].sort()).sort(),
      p.doors
        .map((d) => {
          const wall = p.walls.find((t) => t.id === d.wall)!;
          return [at(wall, d.start), at(wall, d.start + d.width)].sort();
        })
        .sort(),
      p.rooms.map((r) => r.polygon).sort(),
    ]),
    feedback:
      "Weak wall alignment: " +
      [...weak].slice(0, 8).join(",") +
      ". Check missing walls, door gaps and room boundaries.",
  };
}
