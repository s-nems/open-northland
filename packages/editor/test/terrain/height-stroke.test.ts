import { describe, expect, it } from 'vitest';
import type { EditorTerrain, MapModel } from '../../src/model/index.js';
import { type Brush, brushFootprint } from '../../src/terrain/brush.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import {
  cappedHeight,
  type HeightTool,
  heightFalloff,
  heightStroke,
  NOISE_REROLL_MS,
  noiseAmount,
  noisePattern,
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

/** `times` stamps of one stroke of `tool` with `brush` centred on the vertex 12, as an edit of its
 *  own; `between` runs before each stamp. */
function stamp(
  model: MapModel,
  terrain: EditorTerrain,
  tool: HeightTool,
  brush: Brush,
  { times = 1, between = (_stamp: number) => {} } = {},
): void {
  const centre = 12;
  const edit = model.editTerrain(null);
  try {
    const upkeep = terrainUpkeep(terrain, edit, RULES, { protectHandPicked: true });
    const stroke = heightStroke(terrain, edit, upkeep, tool);
    const footprint = brushFootprint(brush, terrain.width, terrain.height);
    for (let at = 0; at < times; at++) {
      between(at);
      stroke.stamp(footprint.stamp(centre % terrain.width, Math.floor(centre / terrain.width)));
    }
    upkeep.settle();
  } finally {
    edit.finish(STEP);
  }
}

const heights = (terrain: EditorTerrain) => Array.from(terrain.lanes.elevation);
const materials = ({ names, lanes }: EditorTerrain) =>
  Array.from(lanes.materials, (at) => names.materials[at]);
/** The heights one stamp of strength 3 and the pattern of the seed 7 at the vertex 12 leaves on flat
 *  ground at 100. */
const PATTERN_SEVEN: readonly number[] = Object.assign(flat(100), {
  6: 99,
  7: 105,
  11: 99,
  12: 88,
  13: 104,
  16: 99,
  17: 98,
});
const ONE: Brush = { size: 1, shape: 'circle' };
const THREE: Brush = { size: 3, shape: 'circle' };
const FIVE: Brush = { size: 5, shape: 'circle' };
/** A clock that stands still. */
const STILL = () => 0;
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
      [{ kind: 'noise', strength: 3, seed: 1, clock: STILL }, 18 + noiseAmount(noisePattern(1, 0), 12, 25)],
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
        writesFrom: () => {},
        settle: () => {},
      },
      { kind: 'level', height: 77 },
    );
    stroke.stamp(brushFootprint(THREE, WIDTH, WIDTH).stamp(2, 2));
    expect(told).toEqual([]);
    expect(edit.finish(STEP)).toBeNull();
  });
});

/** The heights of the plane rising 2 a half cell east and 3 a row south, from 40: the vertex of the
 *  cell (c, r) sits at the node (2c + (r & 1), 2r). */
const tilted = (): number[] =>
  Array.from({ length: WIDTH * WIDTH }, (_, cell) => {
    const column = cell % WIDTH;
    const row = Math.floor(cell / WIDTH);
    return 40 + 2 * (2 * column + (row & 1)) + 3 * row;
  });
/** The vertices a brush of five covers around the vertex 12. */
const covered = (): number[] => Array.from(brushFootprint(FIVE, WIDTH, WIDTH).stamp(2, 2).cells);
const spread = (terrain: EditorTerrain, cells: readonly number[]): number => {
  const under = cells.map((cell) => terrain.lanes.elevation[cell] ?? 0);
  return Math.max(...under) - Math.min(...under);
};
const smooth = (target: 'mean' | 'plane'): HeightTool => ({ kind: 'smooth', strength: 3, target });
const HELD = 40;

describe('„Wygładź”', () => {
  it('leaves a tilted plane as it is toward the plane, and levels it toward the mean', () => {
    const plane = meadow(tilted());
    stamp(plane.model, plane.terrain, smooth('plane'), FIVE, { times: HELD });
    expect(heights(plane.terrain)).toEqual(tilted());
    const mean = meadow(tilted());
    const before = spread(mean.terrain, covered());
    stamp(mean.model, mean.terrain, smooth('mean'), FIVE, { times: HELD });
    // The edge of the brush moves a third of the way at a stamp, so it stops a rounding short.
    expect(before).toBe(20);
    expect(spread(mean.terrain, covered())).toBeLessThanOrEqual(2);
    expect(spread(mean.terrain, [12, ...RING])).toBeLessThanOrEqual(1);
  });

  it('brings a bumpy slope to its plane', () => {
    // Bumps of no slope and no mean of their own: the centre up, the ring's opposite pairs up, down and
    // level, so the plane through the bumpy heights is the slope under them.
    const bumps = tilted();
    for (const [cell, bump] of [
      [12, 6],
      [6, 3],
      [17, 3],
      [7, -6],
      [16, -6],
    ] as const)
      bumps[cell] = (bumps[cell] ?? 0) + bump;
    const { model, terrain } = meadow(bumps);
    stamp(model, terrain, smooth('plane'), FIVE, { times: HELD });
    const plane = tilted();
    for (const cell of [12, ...RING])
      expect(Math.abs((terrain.lanes.elevation[cell] ?? 0) - (plane[cell] ?? 0))).toBeLessThanOrEqual(1);
  });

  it('moves the centre a quarter, a half or all of the way to the mean, and the ring half as far', () => {
    // A peak of 42 over the six beside it at 0: the seven heights' mean is 6.
    for (const [strength, centre, ring] of [
      [1, 33, 1],
      [2, 24, 2],
      [3, 6, 3],
    ] as const) {
      const { model, terrain } = meadow(withCell(flat(0), 12, 42));
      stamp(model, terrain, { kind: 'smooth', strength, target: 'mean' }, THREE);
      expect(terrain.lanes.elevation[12]).toBe(centre);
      expect(RING.map((cell) => terrain.lanes.elevation[cell])).toEqual(RING.map(() => ring));
    }
  });

  it('changes nothing under a brush of one vertex', () => {
    for (const target of ['mean', 'plane'] as const) {
      const { model, terrain } = meadow(withCell(flat(0), 12, 40));
      stamp(model, terrain, smooth(target), ONE);
      expect(terrain.lanes.elevation[12]).toBe(40);
    }
  });
});

describe('„Nierówności”', () => {
  it('moves the vertices of a stamp by the same whole amounts for the same seed', () => {
    const { model, terrain } = meadow(flat(100));
    stamp(model, terrain, { kind: 'noise', strength: 3, seed: 7, clock: STILL }, THREE);
    // The centre by its whole amount, the ring by half of theirs, rounded toward the height before.
    expect(heights(terrain)).toEqual(PATTERN_SEVEN);
  });

  it('gives another stroke seed other bumps', () => {
    const [seven, eight] = [7, 8].map((seed) => {
      const { model, terrain } = meadow(flat(100));
      stamp(model, terrain, { kind: 'noise', strength: 3, seed, clock: STILL }, THREE);
      return heights(terrain);
    });
    expect(eight).not.toEqual(seven);
  });

  it('takes another pattern every reroll interval of a held brush, and keeps it in between', () => {
    /** The heights two stamps of one stroke leave on flat ground, the second `later` ms after the first. */
    const twice = (later: number): number[] => {
      let now = 1000;
      const { model, terrain } = meadow(flat(100));
      stamp(model, terrain, { kind: 'noise', strength: 3, seed: 7, clock: () => now }, THREE, {
        times: 2,
        between: (at) => (now += at === 0 ? 0 : later),
      });
      return heights(terrain);
    };
    // Within the interval the same pattern adds once more.
    const doubled = PATTERN_SEVEN.map((height) => 100 + 2 * (height - 100));
    expect(twice(NOISE_REROLL_MS - 1)).toEqual(doubled);
    expect(twice(NOISE_REROLL_MS)).not.toEqual(doubled);
  });

  it('moves a vertex at most the step of its strength, up and down', () => {
    for (const most of [5, 10, 25]) {
      const amounts = Array.from({ length: 10_000 }, (_, cell) =>
        noiseAmount(noisePattern(1, 0), cell, most),
      );
      expect(amounts.every(Number.isInteger)).toBe(true);
      expect([Math.min(...amounts), Math.max(...amounts)]).toEqual([-most, most]);
    }
  });

  it('refuses a seed that is not a whole number', () => {
    const { model, terrain } = meadow(flat(100));
    expect(() => stamp(model, terrain, { kind: 'noise', strength: 1, seed: 1.5, clock: STILL }, ONE)).toThrow(
      RangeError,
    );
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
