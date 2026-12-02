// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import type { NodeRange } from '../../../../../src/entries/editor/layers/range.js';
import {
  createPlaceShower,
  createShowOnMap,
  nodePlace,
  placeAround,
} from '../../../../../src/entries/editor/shell/map/show-on-map.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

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
  it('gives the map back, centres the view on a node and rings it, without zooming', () => {
    const { show, seen } = shower();
    show(nodePlace(4, 6));
    expect(seen).toEqual({ given: 1, centred: [{ x: 40, y: 60 }], zoomed: [], rings: [{ x: 40, y: 60 }] });
  });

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

  it('frames the members of a group as the box around them', () => {
    expect(placeAround([])).toBeNull();
    expect(placeAround([{ hx: 3, hy: 4 }])).toEqual(nodePlace(3, 4));
    expect(
      placeAround([
        { hx: 3, hy: 9 },
        { hx: 7, hy: 4 },
      ]),
    ).toEqual({ kind: 'nodes', box: { x0: 3, x1: 7, y0: 4, y1: 9 } });
  });

  it('is one named button that runs its show, hidden while there is nothing to show', async () => {
    const words = await loadEditorMessages('pol');
    const control = createShowOnMap(words.shell);
    let shown = 0;
    control.set(() => shown++, '„Plaża”');
    control.element.click();
    expect([shown, control.element.hidden, control.element.getAttribute('aria-label')]).toEqual([
      1,
      false,
      'Pokaż na mapie: „Plaża”',
    ]);
    control.set(null);
    control.element.click();
    expect([shown, control.element.hidden]).toEqual([1, true]);
  });
});
