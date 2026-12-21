import { validate, type Plan, type P } from "./model";
// Local drafting for high contrast orthogonal drawings. Never infer a verified scale.
export function analyze(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  p: Plan,
) {
  const k = p.w / w;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    const [r, g, b, a] = [
      data[i * 4],
      data[i * 4 + 1],
      data[i * 4 + 2],
      data[i * 4 + 3],
    ];
    if (
      a > 170 &&
      ((r < 100 && g < 105 && b < 120) ||
        (b >= 235 &&
          g > 210 &&
          g < 240 &&
          r > 185 &&
          r < 220 &&
          b - r > 35 &&
          r >= 200))
    )
      mask[i] = 1;
  }
  const walls: Plan["walls"] = [],
    doors: Plan["doors"] = [];
  for (const vertical of [false, true]) {
    const n = vertical ? h : w,
      m = vertical ? w : h,
      min = Math.max(14, Math.round(Math.min(w, h) * 0.032));
    const rows: number[][][] = [];
    for (let j = 0; j < m; j++) {
      const line: number[][] = [];
      let start = -1;
      for (let i = 0; i <= n; i++) {
        const on = i < n && mask[vertical ? i * w + j : j * w + i];
        if (on && start < 0) start = i;
        if (!on && start >= 0) {
          if (
            i + 3 < n &&
            [1, 2, 3].some(
              (offset) =>
                mask[vertical ? (i + offset) * w + j : j * w + i + offset],
            )
          )
            continue;
          if (i - start >= min) line.push([start, i]);
          start = -1;
        }
      }
      rows.push(line);
    }
    for (let j = 0; j < m; j++) {
      if (!rows[j].length) continue;
      let end = j;
      while (end + 1 < m && rows[end + 1].length) end++;
      const center = Math.floor((j + end) / 2),
        thick = end - j + 1;
      j = end;
      if (thick < 3 || thick > m * 0.05) continue;
      const pt = (v: number): P =>
        vertical ? [center * k, v * k] : [v * k, center * k];
      const weight = (line: number[][]) =>
        line.reduce((v, [a, b]) => v + b - a, 0);
      const runs = rows
        .slice(end - thick + 1, end + 1)
        .reduce(
          (best, row) => (weight(row) > weight(best) ? row : best),
          rows[center],
        );
      for (let i = 0; i < runs.length; i++) {
        const start = runs[i][0],
          id = "w" + walls.length;
        let stop = runs[i][1];
        while (
          i + 1 < runs.length &&
          runs[i + 1][0] - stop < Math.min(w, h) * 0.19
        ) {
          const gap = runs[i + 1][0] - stop;
          if (gap > thick * 2)
            doors.push({
              id: "D" + String(doors.length + 1).padStart(2, "0"),
              wall: id,
              start: (stop - start) * k,
              width: gap * k,
              source: "estimated",
            });
          stop = runs[++i][1];
        }
        walls.push({ id, a: pt(start), b: pt(Math.min(n - 0.01, stop)) });
      }
    }
  }
  return validate.parse({ ...p, walls, doors, rooms: [] });
}
export async function draft(url: string, p: Plan) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  return analyze(
    ctx.getImageData(0, 0, c.width, c.height).data,
    c.width,
    c.height,
    p,
  );
}
