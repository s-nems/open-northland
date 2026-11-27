import { describe, expect, it } from 'vitest';
import type { EditorTerrain, MapModel } from '../../src/model/index.js';
import { type Brush, brushFootprint } from '../../src/terrain/brush.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import {
  cappedHeight,
  type HeightTool,
  heightFalloff,
  heightStroke,
  NOISE_PATTERNS,
  noiseAmount,
} from '../../src/terrain/height-stroke.js';
import { terrainUpkeep } from '../../src/terrain/terrain-upkeep.js';
import {
  bakedGround,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
  uniformGround,
} from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const WIDTH = 5;
const MEADOW = RULES.rankOf('meadow green');
const WATER = RULES.rankOf('water shallow');

/** A 5 x 5 meadow whose heights are `elevation`. */
const meadow = (elevation: readonly number[]) =>
  openGround({ ...uniformGround(WIDTH, WIDTH, 'meadow green', 'meadow 01'), elevation });
const flat = (height: number): number[] => new Array<number>(WIDTH * WIDTH).fill(height);
const withCell = (heights: number[], cell: number, height: number): number[] => {
  heights[cell] = height;
  return heights;
};

/** One stamp of `tool` with `brush` centred on the vertex 12, as an edit of its own. */
function stamp(model: MapModel, terrain: EditorTerrain, tool: HeightTool, brush: Brush, centre = 12): void {
  const edit = model.editTerrain(null);
  try {
    const upkeep = terrainUpkeep(terrain, edit, RULES, { protectHandPicked: true });
    const stroke = heightStroke(terrain, edit, upkeep, tool);
    const footprint = brushFootprint(brush, terrain.width, terrain.height);
    stroke.stamp(footprint.stamp(centre % terrain.width, Math.floor(centre / terrain.width)));
    upkeep.settle();
  } finally {
    edit.finish(STEP);
  }
}

const heights = (terrain: EditorTerrain) => Array.from(terrain.lanes.elevation);
const materials = ({ names, lanes }: EditorTerrain) =>
  Array.from(lanes.materials, (at) => names.materials[at]);
/** The heights one stamp of strength 3 and pattern 7 at the vertex 12 leaves on flat ground at 100. */
const PATTERN_SEVEN: readonly number[] = Object.assign(flat(100), {
  6: 104,
  7: 96,
  11: 107,
  12: 118,
  13: 92,
  16: 110,
  17: 90,
});
const ONE: Brush = { size: 1, shape: 'circle' };
const THREE: Brush = { size: 3, shape: 'circle' };
/** The vertex 12 and the six beside it. */
const RING = [6, 7, 11, 13, 16, 17];

describe('height falloff', () => {
  it('gives the whole step at the centre and less by the distance, rounded down', () => {
    expect(heightFalloff(5, 0, 1)).toBe(5);
    expect(heightFalloff(5, 1, 1)).toBe(2); // 5 x 1/2
    expect(heightFalloff(10, 2, 4)).toBe(6); // 10 x 3/5
    expect(heightFalloff(25, 3, 3)).toBe(6); // 25 x 1/4
    expect(heightFalloff(25, 0, 0)).toBe(25);
  });
});

describe('height stroke', () => {
  it('raises the centre by the step of its strength and the vertices beside it by the falloff', () => {
    const { model, terrain } = meadow(flat(100));
    stamp(model, terrain, { kind: 'raise', strength: 1 }, THREE);
    const expected = withCell(flat(100), 12, 105);
    for (const cell of RING) expected[cell] = 102;
    expect(heights(terrain)).toEqual(expected);
  });

  it('lowers by 10 and 25 at the higher strengths', () => {
    for (const [strength, step] of [
      [2, 10],
      [3, 25],
    ] as const) {
      const { model, terrain } = meadow(flat(100));
      stamp(model, terrain, { kind: 'lower', strength }, ONE);
      expect(heights(terrain)).toEqual(withCell(flat(100), 12, 100 - step));
    }
  });

  it('keeps the heights within 0 to 250', () => {
    const low = meadow(flat(3));
    stamp(low.model, low.terrain, { kind: 'lower', strength: 1 }, ONE);
    expect(low.terrain.lanes.elevation[12]).toBe(0);
    const high = meadow(flat(248));
    stamp(high.model, high.terrain, { kind: 'raise', strength: 1 }, ONE);
    expect(high.terrain.lanes.elevation[12]).toBe(250);
  });

  it('smooths a vertex a quarter, a half or all of the way to the mean of its six neighbours', () => {
    for (const [strength, height] of [
      [1, 30],
      [2, 20],
      [3, 0],
    ] as const) {
      const { model, terrain } = meadow(withCell(flat(0), 12, 40));
      stamp(model, terrain, { kind: 'smooth', strength }, ONE);
      expect(terrain.lanes.elevation[12]).toBe(height);
    }
  });

  it('rounds a smoothed height toward the height the vertex had', () => {
    // The neighbours hold 9, 9, 9, 9, 9 and 8: a mean of 8.83 under a vertex of 10.
    const below = flat(9);
    below[12] = 10;
    below[6] = 8;
    const down = meadow(below);
    stamp(down.model, down.terrain, { kind: 'smooth', strength: 3 }, ONE);
    expect(down.terrain.lanes.elevation[12]).toBe(9);
    // One neighbour of 7 over a vertex of 0: a mean of 1.17.
    const up = meadow(withCell(flat(0), 6, 7));
    stamp(up.model, up.terrain, { kind: 'smooth', strength: 3 }, ONE);
    expect(up.terrain.lanes.elevation[12]).toBe(1);
  });

  it('smooths every vertex of a stamp by the heights before the stamp', () => {
    const { model, terrain } = meadow(withCell(flat(0), 12, 60));
    stamp(model, terrain, { kind: 'smooth', strength: 3 }, THREE);
    // The peak falls to its neighbours' mean of 0; each neighbour had the peak beside it: 60 / 6.
    const expected = flat(0);
    for (const cell of RING) expected[cell] = 10;
    expect(heights(terrain)).toEqual(expected);
  });

  it('sets one height under the brush', () => {
    const { model, terrain } = meadow(flat(100));
    stamp(model, terrain, { kind: 'level', height: 77 }, THREE);
    const expected = flat(100);
    for (const cell of [12, ...RING]) expected[cell] = 77;
    expect(heights(terrain)).toEqual(expected);
  });

  it('refuses a height outside 0 to 250', () => {
    const { model, terrain } = meadow(flat(0));
    expect(() => stamp(model, terrain, { kind: 'level', height: 251 }, ONE)).toThrow(RangeError);
  });

  it('moves water as it moves land, and leaves it water', () => {
    // A lake with a meadow shore down the west column.
    const cells = Array.from({ length: WIDTH * WIDTH }, (_, cell) => (cell % WIDTH === 0 ? MEADOW : WATER));
    for (const [tool, centre] of [
      [{ kind: 'level', height: 40 }, 40],
      [{ kind: 'raise', strength: 1 }, 23],
      [{ kind: 'lower', strength: 1 }, 13],
      [{ kind: 'noise', strength: 3, pattern: 1 }, 18 + noiseAmount(1, 12, 25)],
    ] as const) {
      const { model, terrain } = openGround({
        ...bakedGround(RULES, WIDTH, WIDTH, cells),
        elevation: flat(18),
      });
      const before = materials(terrain);
      stamp(model, terrain, tool, THREE);
      expect(terrain.lanes.elevation[12]).toBe(centre);
      expect(materials(terrain)).toEqual(before);
    }
  });

  it('tells the upkeep nothing where a stamp changed no height', () => {
    const { model, terrain } = meadow(flat(77));
    const edit = model.editTerrain(null);
    const told: string[] = [];
    const stroke = heightStroke(
      terrain,
      edit,
      {
        covered: () => {},
        patternChanged: () => {},
        groundChanged: () => {},
        elevationChanged: () => told.push('elevation'),
        roadsChanged: () => {},
        settle: () => {},
      },
      { kind: 'level', height: 77 },
    );
    stroke.stamp(brushFootprint(THREE, WIDTH, WIDTH).stamp(2, 2));
    expect(told).toEqual([]);
    expect(edit.finish(STEP)).toBeNull();
  });
});

describe('„Nierówności”', () => {
  it('moves the vertices of a stamp by the same whole amounts for the same pattern', () => {
    const { model, terrain } = meadow(flat(100));
    stamp(model, terrain, { kind: 'noise', strength: 3, pattern: 7 }, THREE);
    // The centre by its whole amount, the ring by half of theirs, rounded toward the height before.
    expect(heights(terrain)).toEqual(PATTERN_SEVEN);
  });

  it('gives another pattern other bumps', () => {
    const [seven, eight] = [7, 8].map((pattern) => {
      const { model, terrain } = meadow(flat(100));
      stamp(model, terrain, { kind: 'noise', strength: 3, pattern }, THREE);
      return heights(terrain);
    });
    expect(eight).not.toEqual(seven);
  });

  it('moves a vertex at most the step of its strength, up and down', () => {
    for (const most of [5, 10, 25]) {
      const amounts = Array.from({ length: 10_000 }, (_, cell) =>
        noiseAmount(NOISE_PATTERNS.initial, cell, most),
      );
      expect(amounts.every(Number.isInteger)).toBe(true);
      expect([Math.min(...amounts), Math.max(...amounts)]).toEqual([-most, most]);
    }
  });

  it('refuses a pattern outside its range', () => {
    const { model, terrain } = meadow(flat(100));
    for (const pattern of [0, NOISE_PATTERNS.most + 1, 1.5])
      expect(() => stamp(model, terrain, { kind: 'noise', strength: 1, pattern }, ONE)).toThrow(RangeError);
  });
});

describe('the cap of the height tools', () => {
  it('keeps a tool within 0 to 250', () => {
    expect([cappedHeight(3, -2), cappedHeight(248, 253), cappedHeight(100, 105)]).toEqual([0, 250, 105]);
  });

  it('leaves a vertex an imported map holds above 250 where it is until a tool lowers it', () => {
    // A raise never lowers it, a smoothing toward higher ground does not lift it, a lowering moves it.
    expect([cappedHeight(253, 258), cappedHeight(253, 255), cappedHeight(255, 252)]).toEqual([253, 253, 252]);
  });
});
