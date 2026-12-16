import { WashMesh } from '@open-northland/render';
import { Container } from 'pixi.js';
import { INK } from './map-label.js';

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

/** The light red of what a click would not place: a refused ghost's tint and a refused outline's line.
 *  An editor design value. */
export const REFUSED_TINT = 0xff6a5a;

/** Half the width of the dark line under every area's outline over the map, in screen px. */
export const AREA_INK_HALF_PX = 2.5;

/** A two-tone line's light colour and the half widths of its two lines, in screen px. */
export interface TwoToneStyle {
  readonly light: number;
  readonly lightHalfPx: number;
  readonly inkHalfPx: number;
}

/**
 * A light line over a wider dark one, which reads on dark forest floor and on snow alike: the outline
 * of the hex under the cursor and of the brush. Drawn anew each time: `clear`, the segments at the
 * view's scale, `commit`.
 */
export interface TwoToneLine {
  readonly container: Container;
  clear(): void;
  /** A segment in world px, as wide on screen at `scale` as the style says. */
  segment(x0: number, y0: number, x1: number, y1: number, scale: number): void;
  commit(): void;
  dispose(): void;
}

export function createTwoToneLine(style: TwoToneStyle): TwoToneLine {
  const ink = new WashMesh();
  const light = new WashMesh();
  ink.host.tint = INK;
  light.host.tint = style.light;
  const container = new Container();
  container.addChild(ink.host, light.host);
  // A tool that ends its stroke as the view goes may draw once more after the line went: it draws nothing.
  let disposed = false;
  return {
    container,
    clear() {
      if (disposed) return;
      ink.shape.clear();
      light.shape.clear();
    },
    segment(x0, y0, x1, y1, scale) {
      if (disposed) return;
      lineQuad(ink, x0, y0, x1, y1, style.inkHalfPx / scale);
      lineQuad(light, x0, y0, x1, y1, style.lightHalfPx / scale);
    },
    commit() {
      if (disposed) return;
      ink.commit();
      light.commit();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ink.destroy();
      light.destroy();
      container.destroy({ children: true });
    },
  };
}
