import type { Plan } from "./model";
export async function load(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error("Choose a file under 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer()),
    head = Array.from(bytes.slice(0, 4)).join();
  let url: string;
  if (head === "37,80,68,70") {
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = (
      await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
    ).default;
    const task = pdf.getDocument({ data: bytes });
    const doc = await task.promise;
    try {
      if (doc.numPages !== 1) throw Error("Choose a single-page PDF.");
      const page = await doc.getPage(1),
        v = page.getViewport({ scale: 1 }),
        viewport = page.getViewport({
          scale: 2400 / Math.max(v.width, v.height),
        });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      url = canvas.toDataURL();
    } finally {
      await task.destroy();
    }
  } else {
    if (head !== "137,80,78,71" && !head.startsWith("255,216,255,"))
      throw Error("Select a PNG, JPEG or PDF.");
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas"),
      k = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    canvas.width = bitmap.width * k;
    canvas.height = bitmap.height * k;
    canvas
      .getContext("2d")!
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    url = canvas.toDataURL();
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  const plan: Plan = {
    version: 1,
    units: "m",
    name: file.name.slice(0, 80),
    w: 10,
    h: (10 * img.height) / img.width,
    scale: "unknown",
    walls: [],
    doors: [],
    rooms: [],
  };
  if (plan.h > 90 || plan.h < 1)
    throw Error("Crop your plan to a standard page shape.");
  return { url, plan };
}
