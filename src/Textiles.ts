import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
// Seeded weave and soft, out-of-focus foliage. No network textures.
function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d")!;
}
function noise(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function textile() {
  const ctx = canvas(512, 512),
    rand = noise(51),
    im = ctx.createImageData(512, 512);
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++) {
      const i = (512 * y + x) * 4,
        v =
          166 +
          rand() * 87 +
          25 * Math.cos((x * Math.PI) / 2) * Math.sin((y * Math.PI) / 4) +
          10 * Math.cos((y * Math.PI) / 2);
      im.data.set([v, v, v, 255], i);
    }
  ctx.putImageData(im, 0, 0);
  const tex = new CanvasTexture(ctx.canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
export const weave = textile();
function outlook() {
  const ctx = canvas(640, 420),
    rnd = noise(42);
  const grad = ctx.createLinearGradient(0, 0, 0, 420);
  grad.addColorStop(0, "#d4e5f0");
  grad.addColorStop(0.55, "#fffced");
  grad.addColorStop(0.56, "#c7ce9e");
  grad.addColorStop(1, "#dedcb2");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 420);
  for (let j = 0; j < 27; j++) {
    const x = rnd() * 720 - 40,
      y = rnd() * 110 + 120,
      rad = 42 + rnd() * 85;
    ctx.strokeStyle = "#8675558c";
    ctx.lineWidth = rad * 0.055;
    ctx.beginPath();
    ctx.moveTo(x, y + rad * 1.4);
    ctx.lineTo(x + 9, y);
    ctx.stroke();
    for (let k = 0; k < 560; k++) {
      const a = rnd() * Math.PI * 2,
        d = rad * Math.sqrt(rnd()),
        v = Math.sin(a) * d;
      ctx.fillStyle =
        "hsla(" +
        (60 + rnd() * 36) +
        ",28%," +
        (52 - v * 0.19 + rnd() * 29) +
        "%,.68)";
      ctx.beginPath();
      ctx.arc(x + d * Math.cos(a) * 0.7, y + v, 1 + rnd() * 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const soft = canvas(640, 420);
  soft.filter = "blur(1.8px)";
  soft.drawImage(ctx.canvas, 0, 0);
  soft.fillStyle = "#fffbea54";
  soft.fillRect(0, 0, 640, 420);
  const tex = new CanvasTexture(soft.canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
export const garden = outlook();

function botanical() {
  const ctx = canvas(240, 350);
  ctx.fillStyle = "#fff5df";
  ctx.fillRect(0, 0, 240, 350);
  ctx.fillStyle = "#e9dac1";
  ctx.fillRect(19, 19, 202, 312);
  ctx.translate(132, 278);
  ctx.rotate(-0.17);
  ctx.strokeStyle = "#776444";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -209);
  ctx.stroke();
  for (let j = 0; j < 14; j++)
    for (const d of [-1, 1]) {
      ctx.save();
      ctx.translate(0, -27 - j * 12);
      ctx.rotate(d * (1.09 - 0.05 * j));
      ctx.fillStyle = j % 3 ? "#606744" : "#8c8c57";
      ctx.beginPath();
      ctx.ellipse(0, -39 + j * 0.8, 5, 41 - j * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  const t = new CanvasTexture(ctx.canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}
export const print = botanical();
