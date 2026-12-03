import { GROUND_KINDS, groundTable, materialTable } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  MOST_GROUND_KINDS,
  NO_KIND,
  pairOfCorners,
  ruledLayer,
  ruledLayers,
  transitionRules,
  triangleKinds,
  VOID_KIND,
} from '../../src/terrain/transition-rule.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';

const MEADOW = GROUND_KINDS.indexOf('meadow');
const MOUNTAIN = GROUND_KINDS.indexOf('mountain');
const SAND = GROUND_KINDS.indexOf('sand');
const WATER = GROUND_KINDS.indexOf('water');
/** Every kind has a record. */
const ALL_DRAWN = (1 << GROUND_KINDS.length) - 1;
// A triangle's corners as bits: A is own, south-east, south-west; B is own, east, south-east.
const OWN = 1;
const SECOND = 2;
const THIRD = 4;
const WIDTH = 9;
const SLOTS = ['a1', 'b1', 'a2', 'b2'] as const;

type Triangle = readonly [column: number, row: number, triangle: 'a' | 'b'];

/** The layers the rule lays on a `WIDTH x WIDTH` map of `ground` with the triangles `others`, as
 *  `column,row slot` to the layer. */
function layersOn(
  ground: number,
  others: readonly (readonly [...Triangle, kind: number])[],
  drawn = ALL_DRAWN,
): Record<string, number> {
  const a = new Uint8Array(WIDTH * WIDTH).fill(ground);
  const b = new Uint8Array(WIDTH * WIDTH).fill(ground);
  for (const [column, row, triangle, kind] of others) (triangle === 'a' ? a : b)[row * WIDTH + column] = kind;
  const map = { minCol: 0, maxCol: WIDTH - 1, minRow: 0, maxRow: WIDTH - 1 };
  const kinds = triangleKinds(
    WIDTH,
    map,
    (cell) => a[cell] ?? ground,
    (cell) => b[cell] ?? ground,
  );
  const layers: Record<string, number> = {};
  for (const [at, layer] of ruledLayers(WIDTH, WIDTH, kinds, map, drawn).entries()) {
    if (layer === BARE_LAYER) continue;
    const cell = Math.floor(at / LAYERS_PER_CELL);
    layers[`${cell % WIDTH},${Math.floor(cell / WIDTH)} ${SLOTS[at % LAYERS_PER_CELL]}`] = layer;
  }
  return layers;
}

describe('transition rule', () => {
  it('lays a higher kind over the twelve triangles around it, on the corners that touch it', () => {
    // Triangle A of the cell (4, 4), an even row, has the corners (4, 4), (4, 5) and (3, 5).
    const meadow = (corners: number) => ruledLayer(MEADOW, corners);
    expect(layersOn(MOUNTAIN, [[4, 4, 'a', MEADOW]])).toEqual({
      // Through the vertex (4, 4) alone: the row above is odd, so its cells 3 and 4 reach it.
      '3,3 a1': meadow(SECOND),
      '3,3 b1': meadow(THIRD),
      '4,3 a1': meadow(THIRD),
      // Across each of the triangle's three sides.
      '3,4 b1': meadow(SECOND | THIRD),
      '4,4 b1': meadow(OWN | THIRD),
      '3,5 b1': meadow(OWN | SECOND),
      // Through (3, 5) or (4, 5) alone.
      '3,4 a1': meadow(SECOND),
      '5,4 a1': meadow(THIRD),
      '2,5 b1': meadow(SECOND),
      '3,5 a1': meadow(OWN),
      '4,5 a1': meadow(OWN),
      '4,5 b1': meadow(OWN),
    });
  });

  it('lays nothing over a kind that ranks above the neighbour, and every kind over ground of no kind', () => {
    expect(layersOn(MEADOW, [[4, 4, 'a', MOUNTAIN]])).toEqual({});
    expect(Object.keys(layersOn(NO_KIND, [[4, 4, 'a', WATER]]))).toHaveLength(12);
  });

  it('lays the two highest kinds in two layers and drops a third', () => {
    // Meadow in A of (4, 4), mountain in B of (4, 4) and sand in A of (3, 3) all touch the vertex
    // (4, 4). B of (3, 4) and B of (3, 3) have three kinds over them and take meadow and mountain;
    // the sand triangle takes both, the mountain one meadow alone.
    expect(
      layersOn(WATER, [
        [4, 4, 'a', MEADOW],
        [4, 4, 'b', MOUNTAIN],
        [3, 3, 'a', SAND],
      ]),
    ).toEqual({
      '3,2 a1': ruledLayer(SAND, SECOND),
      '3,2 b1': ruledLayer(SAND, THIRD),
      '4,2 a1': ruledLayer(SAND, THIRD),
      '2,3 a1': ruledLayer(SAND, SECOND),
      '2,3 b1': ruledLayer(SAND, SECOND | THIRD),
      '3,3 a1': ruledLayer(MEADOW, SECOND),
      '3,3 b1': ruledLayer(MEADOW, THIRD),
      '3,3 a2': ruledLayer(MOUNTAIN, SECOND),
      '3,3 b2': ruledLayer(MOUNTAIN, THIRD),
      '4,3 a1': ruledLayer(MEADOW, THIRD),
      '4,3 b1': ruledLayer(MOUNTAIN, THIRD),
      '4,3 a2': ruledLayer(MOUNTAIN, SECOND | THIRD),
      '5,3 a1': ruledLayer(MOUNTAIN, THIRD),
      '2,4 b1': ruledLayer(SAND, SECOND),
      '3,4 a1': ruledLayer(MEADOW, SECOND),
      '3,4 b1': ruledLayer(MEADOW, SECOND | THIRD),
      '3,4 a2': ruledLayer(SAND, OWN),
      '3,4 b2': ruledLayer(MOUNTAIN, SECOND),
      '4,4 b1': ruledLayer(MEADOW, OWN | THIRD),
      '5,4 a1': ruledLayer(MEADOW, THIRD),
      '5,4 b1': ruledLayer(MOUNTAIN, OWN),
      '5,4 a2': ruledLayer(MOUNTAIN, OWN | THIRD),
      '2,5 b1': ruledLayer(MEADOW, SECOND),
      '3,5 a1': ruledLayer(MEADOW, OWN),
      '3,5 b1': ruledLayer(MEADOW, OWN | SECOND),
      '3,5 b2': ruledLayer(MOUNTAIN, SECOND),
      '4,5 a1': ruledLayer(MEADOW, OWN),
      '4,5 b1': ruledLayer(MEADOW, OWN),
      '4,5 a2': ruledLayer(MOUNTAIN, OWN),
      '4,5 b2': ruledLayer(MOUNTAIN, OWN),
    });
  });

  it('leaves the layer of a kind on all three corners bare and gives the next kind the second layer', () => {
    // A of (4, 4) lies between meadow on B of (4, 4) and B of (3, 4), which touch all its corners,
    // and mountain on A of (3, 5), which touches its south-west corner.
    const layers = layersOn(WATER, [
      [4, 4, 'b', MEADOW],
      [3, 4, 'b', MEADOW],
      [3, 5, 'a', MOUNTAIN],
    ]);
    expect([layers['4,4 a1'], layers['4,4 a2']]).toEqual([undefined, ruledLayer(MOUNTAIN, THIRD)]);
  });

  it('lays no overlay of a kind without a record, and none on or from void', () => {
    expect(layersOn(WATER, [[4, 4, 'a', MEADOW]], ALL_DRAWN & ~(1 << MEADOW))).toEqual({});
    expect(layersOn(VOID_KIND, [[4, 4, 'a', MEADOW]])).toEqual({});
    expect(layersOn(WATER, [[4, 4, 'a', VOID_KIND]])).toEqual({});
  });

  it('lays nothing in the frame of two cells, whose vertices count for no kind', () => {
    // Meadow in A of (2, 2), the first cell off the frame: of the twelve triangles around it only
    // the four off the frame take it.
    expect(layersOn(MOUNTAIN, [[2, 2, 'a', MEADOW]])).toEqual({
      '2,2 b1': ruledLayer(MEADOW, OWN | THIRD),
      '3,2 a1': ruledLayer(MEADOW, THIRD),
      '2,3 a1': ruledLayer(MEADOW, OWN),
      '2,3 b1': ruledLayer(MEADOW, OWN),
    });
    // Mountain in both triangles of (2, 2) on a meadow map. Triangle B has meadow on all three
    // corners; A's south-west corner (1, 3) lies in the frame and carries none, so A takes meadow
    // on the other two.
    expect(
      layersOn(MEADOW, [
        [2, 2, 'a', MOUNTAIN],
        [2, 2, 'b', MOUNTAIN],
      ]),
    ).toEqual({ '2,2 a1': ruledLayer(MEADOW, OWN | SECOND) });
  });

  it('answers the same over a box as over the whole map', () => {
    const others = [
      [4, 4, 'a', MEADOW],
      [5, 3, 'b', MOUNTAIN],
      [3, 5, 'a', SAND],
      [6, 6, 'b', VOID_KIND],
    ] as const;
    const whole = layersOn(WATER, others);
    const a = new Uint8Array(WIDTH * WIDTH).fill(WATER);
    const b = new Uint8Array(WIDTH * WIDTH).fill(WATER);
    for (const [column, row, triangle, kind] of others)
      (triangle === 'a' ? a : b)[row * WIDTH + column] = kind;
    const box = { minCol: 3, maxCol: 5, minRow: 4, maxRow: 5 };
    const around = { minCol: 1, maxCol: 7, minRow: 2, maxRow: 7 };
    const kinds = triangleKinds(
      WIDTH,
      around,
      (cell) => a[cell] ?? WATER,
      (cell) => b[cell] ?? WATER,
    );
    const boxed: Record<string, number> = {};
    const columns = box.maxCol - box.minCol + 1;
    for (const [at, layer] of ruledLayers(WIDTH, WIDTH, kinds, box, ALL_DRAWN).entries()) {
      if (layer === BARE_LAYER) continue;
      const cell = Math.floor(at / LAYERS_PER_CELL);
      const place = `${box.minCol + (cell % columns)},${box.minRow + Math.floor(cell / columns)}`;
      boxed[`${place} ${SLOTS[at % LAYERS_PER_CELL]}`] = layer;
    }
    const inBox = ([key]: readonly [string, number]) => {
      const [column = 0, row = 0] = key.split(' ')[0]?.split(',').map(Number) ?? [];
      return column >= box.minCol && column <= box.maxCol && row >= box.minRow && row <= box.maxRow;
    };
    expect(Object.keys(boxed).length).toBeGreaterThan(6);
    expect(boxed).toEqual(Object.fromEntries(Object.entries(whole).filter(inBox)));
  });
});

describe('transition rules of a content set', () => {
  it('holds every listed ground kind in one set of kinds', () => {
    expect(GROUND_KINDS.length).toBeLessThanOrEqual(MOST_GROUND_KINDS);
  });

  const rules = transitionRules(materialTable(GROUND_VIEW), groundTable(GROUND_VIEW), GROUND_TRANSITIONS);

  it('reads a pattern as its kind, as void, or as ground of no kind', () => {
    expect(
      [
        'meadow 01',
        'mountain 01',
        'block water shallow 00 00 00',
        'block mud 00 00 00',
        'border',
        'moss',
      ].map(rules.kindOf),
    ).toEqual([MEADOW, MOUNTAIN, WATER, NO_KIND, VOID_KIND, NO_KIND]);
  });

  it('reads a record as the kind it draws, whatever the letter case, and knows the kinds without one', () => {
    expect(['meadow 2', 'coast 1', 'mountain 1', 'moss 1'].map(rules.kindOfRecord)).toEqual([
      MEADOW,
      MEADOW,
      MOUNTAIN,
      NO_KIND,
    ]);
    expect(rules.drawn).toBe((1 << MEADOW) | (1 << MOUNTAIN));
    expect(() => rules.recordAt(WATER, 0, 0, 'a', 0)).toThrow(RangeError);
  });

  it('picks one of a kind’s first two records by the place, each about as often', () => {
    const picked = new Map<string, number>();
    for (let row = 0; row < 40; row++) {
      for (let column = 0; column < 40; column++) {
        for (const triangle of ['a', 'b'] as const) {
          for (const layer of [0, 1]) {
            const name = rules.recordAt(MEADOW, column, row, triangle, layer);
            picked.set(name, (picked.get(name) ?? 0) + 1);
            expect(rules.recordAt(MEADOW, column, row, triangle, layer)).toBe(name);
          }
        }
      }
    }
    expect([...picked.keys()].sort()).toEqual(['meadow 1', 'meadow 2']);
    expect(picked.get('meadow 1')).toBeGreaterThan(3000);
    expect(picked.get('meadow 1')).toBeLessThan(3400);
    expect(rules.recordAt(MOUNTAIN, 3, 5, 'b', 1)).toBe('mountain 1');
  });

  it('names the pair that covers the corners of each triangle', () => {
    // FORMAT pairs 0 to 5: A covers own and south-west, own and south-east, both lower corners,
    // south-east, south-west, own; B the same with east for south-west and south-east for the third.
    const masks = [OWN | THIRD, OWN | SECOND, SECOND | THIRD, SECOND, THIRD, OWN];
    expect(masks.map((corners) => pairOfCorners('a', corners))).toEqual([0, 1, 2, 3, 4, 5]);
    const masksB = [OWN | SECOND, OWN | THIRD, SECOND | THIRD, THIRD, SECOND, OWN];
    expect(masksB.map((corners) => pairOfCorners('b', corners))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(() => pairOfCorners('a', OWN | SECOND | THIRD)).toThrow(RangeError);
  });
});
