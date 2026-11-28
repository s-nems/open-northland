import type { SelectionRingBody } from '@open-northland/render';
import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createRingSizes, NODE_RING } from '../../../../../src/entries/editor/stages/objects/ring-sizes.js';

const NODE_WIDTH = 64;
const HOUSE_AT = { hx: 10, hy: 10 };
const WOMAN_AT = { hx: 14, hy: 11 };
const BUSH_NODE = 3 * NODE_WIDTH + 5;
const BUSH_BOX = { minX: 100, maxX: 160, minY: 40, maxY: 90 };
const FEET_X = 120;

const WORLD: WorldSnapshot = {
  tick: 1,
  events: [],
  entities: [
    {
      id: 1,
      components: {
        Position: positionOfNode(HOUSE_AT.hx, HOUSE_AT.hy),
        Building: { buildingType: 5, tribe: 1, built: 1, level: 0 },
        Owner: { player: 0 },
      },
    },
    {
      id: 2,
      components: {
        Position: positionOfNode(WOMAN_AT.hx, WOMAN_AT.hy),
        Settler: { tribe: 1, jobType: 2 },
        Person: { person: true },
        Owner: { player: 0 },
      },
    },
  ],
};

describe('the rings round selected things', () => {
  it("asks the game's ring of each unit by its kind, fits a landscape object to its picture and rings a bare node by its diamond", () => {
    const asked: [number, SelectionRingBody][] = [];
    const ringOf = createRingSizes({
      world: () => ({ snapshot: WORLD }),
      renderer: {
        entitySelectionEllipse(ref, body) {
          asked.push([ref, body]);
          return { cx: 0, cy: 0, rx: ref, ry: ref };
        },
      },
      objectBounds: (node) => (node === BUSH_NODE ? BUSH_BOX : undefined),
      nodeWidth: () => NODE_WIDTH,
    });
    ringOf(HOUSE_AT.hy * NODE_WIDTH + HOUSE_AT.hx, 0);
    ringOf(WOMAN_AT.hy * NODE_WIDTH + WOMAN_AT.hx, 0);
    expect(asked).toEqual([
      [1, 'sprite'],
      [2, 'settler'],
    ]);
    const bush = ringOf(BUSH_NODE, FEET_X);
    expect(bush.rx).toBe((BUSH_BOX.maxX - BUSH_BOX.minX) / 2);
    expect(bush.cx).toBe((BUSH_BOX.minX + BUSH_BOX.maxX) / 2 - FEET_X);
    expect(bush.ry).toBeLessThan(bush.rx);
    expect(ringOf(0, 0)).toBe(NODE_RING);
  });
});
