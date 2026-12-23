import type { GfxInHouseProgram } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { fromStand, inHouseOverlays, inHousePose } from '../../../src/data/scene/in-house.js';
import { collectSpriteScene } from '../../../src/data/scene/index.js';
import { readAtomicElapsed } from '../../../src/data/scene/snapshot-readers/unit-readers.js';
import { ONE, tileToScreen } from '../../../src/index.js';
import { entity, snapshotOf } from '../../support/fixtures.js';

/**
 * The indoor craft choreography: the `gfxanimmode 2` program's own reading (which walk or clip is live
 * at a moment, and where in the room it puts the worker), and the scene branch that draws a worker its
 * content choreographs instead of leaving it hidden in the house.
 */

const VIKING = 1;
const BAKER = 20;
const MAKE_BREAD = 47;
const FLOUR = 11;
const BREAD = 19;

/** The viking baker's program, trimmed to the shape that matters here: a seed point, one walk in with
 *  flour, the knead sub-clip, and one walk out with bread, with the druid's cauldron fire and smoke
 *  staged in front of the walks the way every extracted program lists its overlays. */
const BAKER_PROGRAM: GfxInHouseProgram = {
  tribe: VIKING,
  job: BAKER,
  action: MAKE_BREAD,
  entries: [
    { kind: 'landscape', name: 'fx fire small', x: 69, y: 66, from: 10, to: 90 },
    { kind: 'landscape', name: 'fx smoke', x: 72, y: 30, from: 10, to: 95 },
    { kind: 'walk', dir: 3, goodType: FLOUR, x: 75, y: 29, from: 0, to: 0 },
    { kind: 'walk', dir: 2, goodType: FLOUR, x: 15, y: 45, from: 0, to: 20 },
    { kind: 'clip', action: MAKE_BREAD, subId: 1, dir: 5, from: 20, to: 60 },
    { kind: 'walk', dir: 0, goodType: BREAD, x: 75, y: 29, from: 60, to: 100 },
  ],
};

describe('inHousePose', () => {
  it('interpolates a walk across its own window', () => {
    const half = inHousePose(BAKER_PROGRAM, 10, 100); // halfway through the 0..20 window
    expect(half).toMatchObject({ state: 'moving', dx: 45, dy: 37, goodType: FLOUR, dir: 2 });
  });

  it('reads a zero-length performance as its opening moment instead of dividing by zero', () => {
    expect(inHousePose(BAKER_PROGRAM, 0, 0)).toMatchObject({ state: 'moving', dx: 75, dy: 29 });
  });
});

describe('fromStand', () => {
  const PUMP = 44;
  const WATER = 1;
  const DOOR = { x: -16, y: 22 } as const;
  const CRANK = { x: 18, y: 10 } as const;
  /** The well pump's shape: from the door round the well to the crank, the pump, back to the door. */
  const pump: GfxInHouseProgram = {
    tribe: VIKING,
    job: 6,
    action: PUMP,
    entries: [
      { kind: 'walk', dir: 3, goodType: 0, ...DOOR, from: 0, to: 0 },
      { kind: 'walk', dir: 0, goodType: 0, x: 8, y: 20, from: 0, to: 10 },
      { kind: 'walk', dir: 5, goodType: 0, ...CRANK, from: 10, to: 15 },
      { kind: 'clip', action: PUMP, subId: 1, dir: 4, from: 15, to: 90 },
      { kind: 'walk', dir: 2, goodType: WATER, x: 8, y: 20, from: 90, to: 95 },
      { kind: 'walk', dir: 3, goodType: WATER, ...DOOR, from: 95, to: 100 },
    ],
  };
  const STAND = { x: 34, y: 38 } as const;
  const DURATION = 100;

  it('steps straight from the stand to the crank rather than round from the door', () => {
    const program = fromStand(pump, STAND);
    expect(inHousePose(program, 0, DURATION)).toMatchObject({ dx: STAND.x, dy: STAND.y });
    const halfway = inHousePose(program, 7.5, DURATION);
    expect(halfway).toMatchObject({ dx: (STAND.x + CRANK.x) / 2, dy: (STAND.y + CRANK.y) / 2 });
    expect(inHousePose(program, 50, DURATION)).toMatchObject({ dx: CRANK.x, dy: CRANK.y, state: 'acting' });
  });

  it('walks back to the stand with the water once the pump ends', () => {
    const program = fromStand(pump, STAND);
    expect(inHousePose(program, 95, DURATION)).toMatchObject({ goodType: WATER, state: 'moving' });
    expect(inHousePose(program, DURATION, DURATION)).toMatchObject({ dx: STAND.x, dy: STAND.y });
  });
});

describe('inHouseOverlays', () => {
  it('stages each effect only while its own window is open, in file order', () => {
    expect(inHouseOverlays(BAKER_PROGRAM, 5, 100)).toEqual([]);
    expect(inHouseOverlays(BAKER_PROGRAM, 50, 100)).toEqual([
      { name: 'fx fire small', dx: 69, dy: 66 },
      { name: 'fx smoke', dx: 72, dy: 30 },
    ]);
    // The fire dies at 90 while the smoke lingers to 95.
    expect(inHouseOverlays(BAKER_PROGRAM, 92, 100)).toEqual([{ name: 'fx smoke', dx: 72, dy: 30 }]);
    expect(inHouseOverlays(BAKER_PROGRAM, 100, 100)).toEqual([]);
  });
});

/** A baker mid-batch inside the bakery at tile (4, 4), the shape the sim leaves behind. */
function bakingSnapshot(elapsed = 30, duration = 100) {
  const bakery = entity(10, 4, 4, { Building: { buildingType: 1, look: VIKING, built: ONE, level: 0 } });
  const baker = entity(1, 6, 6, {
    Settler: { tribe: VIKING, jobType: BAKER },
    Resting: { at: 10 },
    CurrentAtomic: {
      atomicId: MAKE_BREAD,
      duration,
      effect: { kind: 'produce', recipeOutput: BREAD },
      targetEntity: 10,
    },
    AtomicClock: { pendingElapsed: elapsed },
  });
  return snapshotOf([bakery, baker]);
}

const lookup = (tribe: number, job: number, action: number): GfxInHouseProgram | undefined =>
  tribe === VIKING && job === BAKER && action === MAKE_BREAD ? BAKER_PROGRAM : undefined;

describe('a choreographed worker in the sprite scene', () => {
  it('advances a started craft clock with snapshot ticks while its component objects stay unchanged', () => {
    const bakery = entity(10, 4, 4, { Building: { buildingType: 1, look: VIKING, built: ONE, level: 0 } });
    const baker = entity(1, 6, 6, {
      Settler: { tribe: VIKING, jobType: BAKER },
      Resting: { at: 10 },
      CurrentAtomic: {
        atomicId: MAKE_BREAD,
        duration: 100,
        effect: { kind: 'produce', recipeOutput: BREAD },
        targetEntity: 10,
      },
      AtomicClock: { startedAt: 12 },
    });
    const entities = [bakery, baker];
    const house = tileToScreen(4, 4);
    for (const [tick, elapsed, dx, dy] of [
      [17, 5, 60, 33],
      [18, 6, 57, 33.8],
    ] as const) {
      const scene = collectSpriteScene(snapshotOf(entities, tick), { inHousePrograms: lookup });
      const drawn = scene.items.find((i) => i.ref === baker.id);
      expect(readAtomicElapsed(baker.components, tick)).toBe(elapsed);
      expect(drawn).toMatchObject({ inHouse: true, state: 'moving', carryGood: FLOUR });
      expect(drawn?.x).toBeCloseTo(house.x + dx);
      expect(drawn?.y).toBeCloseTo(house.y + dy);
    }
    for (const [tick, elapsed, progress] of [
      [42, 30, 0.25],
      [43, 31, 0.275],
    ] as const) {
      const scene = collectSpriteScene(snapshotOf(entities, tick), { inHousePrograms: lookup });
      const drawn = scene.items.find((i) => i.ref === baker.id);
      expect(readAtomicElapsed(baker.components, tick)).toBe(elapsed);
      expect(drawn).toMatchObject({ inHouse: true, state: 'acting' });
      expect(drawn?.craftClip).toEqual({ action: MAKE_BREAD, subId: 1, progress });
      expect(drawn?.x).toBe(house.x + 15);
      expect(drawn?.y).toBe(house.y + 45);
    }
    expect(baker.components.AtomicClock).toEqual({ startedAt: 12 });
  });

  it('draws the worker against its workplace’s anchor, offset by the program', () => {
    const scene = collectSpriteScene(bakingSnapshot(), { inHousePrograms: lookup });
    const drawn = scene.items.find((i) => i.kind === 'settler');
    const house = tileToScreen(4, 4);
    // Anchored on the bakery, not on the doorstep the sim left it standing on.
    expect(drawn).toMatchObject({ x: house.x + 15, y: house.y + 45, inHouse: true, state: 'acting' });
    expect(drawn?.craftClip).toEqual({ action: MAKE_BREAD, subId: 1, progress: 0.25 });
    expect(drawn?.frozen).toBeUndefined();
  });

  it('keeps the selected worker at his craft instead of soloing him into the portrait', () => {
    const scene = collectSpriteScene(bakingSnapshot(), { inHousePrograms: lookup, portraitRef: 1 });
    const drawn = scene.items.find((i) => i.kind === 'settler');
    // Without this the portrait subject skips the craft branch and is force-hidden on the map, so
    // selecting a craftsman empties his workshop while his co-workers keep working.
    expect(drawn).toMatchObject({ inHouse: true, state: 'acting' });
    expect(drawn?.portraitOnly).toBeUndefined();
  });

  it('still solos an indoor subject whose craft nothing choreographs', () => {
    const scene = collectSpriteScene(bakingSnapshot(), { portraitRef: 1 });
    expect(scene.items.find((i) => i.kind === 'settler')?.portraitOnly).toBe(true);
  });

  it('keeps an unchoreographed craft out of sight, as it is without the programs at all', () => {
    const none = collectSpriteScene(bakingSnapshot(), {});
    expect(none.items.some((i) => i.kind === 'settler')).toBe(false);
    const otherTrade = collectSpriteScene(bakingSnapshot(), {
      inHousePrograms: () => undefined,
    });
    expect(otherTrade.items.some((i) => i.kind === 'settler')).toBe(false);
    // Still pooled either way - it is hidden, not gone.
    expect(none.liveRefs.has(1)).toBe(true);
  });
});
