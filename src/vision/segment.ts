import type { ExtractionProvider } from "../harness/profiles/access-twin/tools";
import { validate } from "../model";
import { overlay, raster } from "./overlay";
import { submitRemote, type RemoteSession } from "./remote";
export type OpeningHint = {
  kind: "door" | "window";
  x: number;
  y: number;
  width: number;
  height: number;
};

export function segmentationProvider(
  review: (url: string) => void,
  hints?: (items: OpeningHint[]) => void,
  remote?: RemoteSession,
): ExtractionProvider {
  return {
    managed: true,
    async extract({ image, plan }, signal) {
      const pixels = await raster(image);
      const c = document.createElement("canvas");
      c.width = pixels.width;
      c.height = pixels.height;
      c.getContext("2d")!.putImageData(pixels, 0, 0);
      const body = await new Promise<Blob>((resolve, reject) =>
        c.toBlob((b) =>
          b ? resolve(b) : reject(Error("PNG encoding failed")),
        ),
      );
      signal.throwIfAborted();
      const res = remote ? await submitRemote(remote, body, signal) : await fetch("/api/segment", {
        method: "POST",
        headers: { "X-Twin-Local": "segment" },
        body,
        signal,
      });
      if (!res.ok) throw Error("Segmentation unavailable");
      const response = await res.json();
      const raw = validate.parse(response);
      if (Array.isArray(response.hints))
        hints?.(
          response.hints.filter(
            (v: OpeningHint) =>
              v &&
              (v.kind === "door" || v.kind === "window") &&
              [v.x, v.y, v.width, v.height].every(
                (t) => Number.isFinite(t) && t >= 0 && t <= 1,
              ),
          ),
        );
      const x = plan.w / raw.w,
        y = plan.h / raw.h;
      const point = ([u, v]: [number, number]): [number, number] => [
        Math.min(plan.w, u * x),
        Math.min(plan.h, v * y),
      ];
      const horizontal = new Set(
        raw.walls.filter((w) => w.a[1] === w.b[1]).map((w) => w.id),
      );
      const draft = validate.parse({
        ...plan,
        walls: raw.walls.map((w) => ({ ...w, a: point(w.a), b: point(w.b) })),
        rooms: raw.rooms.map((r) => ({ ...r, polygon: r.polygon.map(point) })),
        doors: raw.doors.map((d) => {
          const k = horizontal.has(d.wall) ? x : y;
          return {
            ...d,
            start: d.start * k,
            width: d.width * k,
            source: "estimated",
          };
        }),
      });
      review(overlay(pixels, draft));
      return draft;
    },
  };
}
