import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  editorTerrainOf,
  lanePatchOf,
  TERRAIN_LANES,
  type TerrainLane,
  writeLanePatch,
} from '@open-northland/editor/model';
import { expect, it } from 'vitest';
import { decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import { createTerrainKey } from '../../../../src/editor/view/world/terrain-key.js';

/** Wider than one tile and not a whole number of them, so boxes cross tiles and edges. */
const WIDTH = 40;
const HEIGHT = 34;
const EDITS = 300;
/** Few values on a small corner, so the edits come back to states seen before. */
const VALUES = 2;
const CORNER = 30;
const LANES: readonly TerrainLane[] = ['elevation', 'groundA', 'roughness', 'objectType'];

function rolls(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor(state / 65_536) % below;
  };
}

it('keys two states of the lanes alike exactly when they hold the same values', () => {
  const roll = rolls(11);
  const edited = editorTerrainOf(decodedTerrain(WIDTH, HEIGHT));
  // The key follows its own copy of the lanes, as the world's worker holds one.
  const held = editorTerrainOf(decodedTerrain(WIDTH, HEIGHT));
  const key = createTerrainKey(held);
  const seen = new Map<string, string>([[JSON.stringify(held.lanes), key.value()]]);
  for (let at = 0; at < EDITS; at++) {
    const lane = LANES[roll(LANES.length)] ?? 'elevation';
    const stride = TERRAIN_LANES[lane].grid === 'cells' ? WIDTH : WIDTH * HALF_CELLS_PER_CELL;
    const minX = roll(CORNER);
    const minY = roll(CORNER);
    const box = { minX, maxX: minX + roll(2), minY, maxY: minY + roll(2) };
    const values = edited.lanes[lane];
    for (let y = box.minY; y <= box.maxY; y++)
      for (let x = box.minX; x <= box.maxX; x++) values[y * stride + x] = roll(VALUES);
    const patch = lanePatchOf(edited.lanes, lane, stride, box);
    key.before(patch);
    writeLanePatch(held.lanes, patch);
    key.after(patch);
    const state = JSON.stringify(held.lanes);
    const before = seen.get(state);
    if (before !== undefined) expect(key.value(), `edit ${at}`).toBe(before);
    else {
      expect([...seen.values()], `edit ${at}`).not.toContain(key.value());
      seen.set(state, key.value());
    }
  }
  // The edits came back to states seen before as well as reaching new ones.
  expect(seen.size).toBeGreaterThan(1);
  expect(seen.size).toBeLessThan(EDITS);
});
