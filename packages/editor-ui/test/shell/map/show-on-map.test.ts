// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import type { NodeRange } from '../../../src/layers/range.js';
import { createPlaceShower } from '../../../src/shell/map/show-on-map.js';

/** World px per node in the fake view, and the view's size in world px at scale 1. */
const NODE_PX = 10;
const VIEW_PX = 100;
const SCALE = 1;

function shower() {
  const seen = {
    given: 0,
    centred: [] as { x: number; y: number }[],
    zoomed: [] as number[],
    rings: [] as { x: number; y: number }[],
  };
  const show = createPlaceShower({
    giveMap: () => {
      seen.given++;
    },
    worldBox: (box: NodeRange) => ({
      minX: box.x0 * NODE_PX,
      maxX: box.x1 * NODE_PX,
      minY: box.y0 * NODE_PX,
      maxY: box.y1 * NODE_PX,
    }),
    camera: {
      camera: () => ({ offsetX: 0, offsetY: 0, scale: SCALE }),
      centreOn: (x, y) => seen.centred.push({ x, y }),
      uncoveredView: () => ({ minX: 0, minY: 0, maxX: VIEW_PX, maxY: VIEW_PX }),
      zoomTo: (scale) => seen.zoomed.push(scale),
    },
    ring: (at) => seen.rings.push(at),
  });
  return { show, seen };
}

describe('„Pokaż na mapie”', () => {
  it('frames an area too big for the view by zooming out about its centre, and never zooms in', () => {
    const { show, seen } = shower();
    show({ kind: 'nodes', box: { x0: 0, x1: 40, y0: 0, y1: 10 } });
    show({ kind: 'nodes', box: { x0: 0, x1: 2, y0: 0, y1: 2 } });
    expect(seen.centred).toEqual([
      { x: 200, y: 50 },
      { x: 10, y: 10 },
    ]);
    expect(seen.zoomed).toHaveLength(1);
    expect(seen.zoomed[0]).toBeLessThan(SCALE);
  });

  it("centres an area on its own centre rather than its box's middle", () => {
    const { show, seen } = shower();
    show({ kind: 'nodes', box: { x0: 0, x1: 6, y0: 0, y1: 6 }, centre: { hx: 2, hy: 2 } });
    expect([seen.centred, seen.rings]).toEqual([[{ x: 20, y: 20 }], [{ x: 20, y: 20 }]]);
  });
});
