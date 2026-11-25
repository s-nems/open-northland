import type { WashMesh } from '@open-northland/render';

/** A line `half` world px either side of the segment from `(x0, y0)` to `(x1, y1)` and as far past
 *  each end, as one quad, so two lines meeting at a corner close it. */
export function lineQuad(mesh: WashMesh, x0: number, y0: number, x1: number, y1: number, half: number): void {
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (length === 0) return;
  const ux = ((x1 - x0) / length) * half;
  const uy = ((y1 - y0) / length) * half;
  const ax = x0 - ux;
  const ay = y0 - uy;
  const bx = x1 + ux;
  const by = y1 + uy;
  mesh.shape.quad(ax - uy, ay + ux, bx - uy, by + ux, bx + uy, by - ux, ax + uy, ay - ux);
}

/** {@link lineQuad} in dashes `dash` long with gaps `gap` long, from the segment's start; a dash the end
 *  cuts short stays short. */
export function dashedLineQuads(
  mesh: WashMesh,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  half: number,
  dash: number,
  gap: number,
): void {
  const length = Math.hypot(x1 - x0, y1 - y0);
  for (let from = 0; from < length; from += dash + gap) {
    const to = Math.min(length, from + dash);
    lineQuad(
      mesh,
      x0 + ((x1 - x0) * from) / length,
      y0 + ((y1 - y0) * from) / length,
      x0 + ((x1 - x0) * to) / length,
      y0 + ((y1 - y0) * to) / length,
      half,
    );
  }
}
