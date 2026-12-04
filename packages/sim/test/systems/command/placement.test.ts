import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building } from '../../../src/components/index.js';
import { halfCellMapFromCells, Simulation } from '../../../src/index.js';
import { aiContent } from '../../fixtures/ai-content.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { HQ_TYPE, VIKING } from '../computer-player/support.js';

const GRASS = 0;
const WATER = 1;
const MAP_CELLS = 30;
/** Cell rows from this one down are sea. */
const SHORE_ROW = 15;
/** The fixture headquarters' door, half-cell rows below its anchor. */
const HQ_DOOR_DY = 4;

function coastMap() {
  const typeIds = Array.from({ length: MAP_CELLS * MAP_CELLS }, (_, i) =>
    Math.floor(i / MAP_CELLS) >= SHORE_ROW ? WATER : GRASS,
  );
  return halfCellMapFromCells({ width: MAP_CELLS, height: MAP_CELLS, typeIds });
}

/** The fixture content, its headquarters made a ship house when `ignoreContinents` is set. */
function content(ignoreContinents: boolean) {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: base.buildings.map((b) => (b.typeId === HQ_TYPE ? { ...b, ignoreContinents } : b)),
    }),
  );
}

/** How many buildings stand after one forced `placeBuilding` at half-cell `(20, hy)`. */
function forcedHouseCount(hy: number, ignoreContinents = false): number {
  const sim = new Simulation({ seed: 1, content: content(ignoreContinents), map: coastMap() });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HQ_TYPE, VIKING),
    x: 20,
    y: hy,
    force: true,
  });
  sim.step();
  return [...sim.world.query(Building)].length;
}

const SHORE_HY = 2 * SHORE_ROW;

describe('placeBuilding - a forced house on water', () => {
  it('stands on land with its door on land', () => {
    expect(forcedHouseCount(SHORE_HY - HQ_DOOR_DY - 2)).toBe(1);
  });

  it('is refused with its anchor on open water', () => {
    expect(forcedHouseCount(SHORE_HY + 10)).toBe(0);
  });

  it('is refused with its door on open water', () => {
    expect(forcedHouseCount(SHORE_HY - 2)).toBe(0);
  });

  it('stands on water as a ship house', () => {
    expect(forcedHouseCount(SHORE_HY + 10, true)).toBe(1);
  });
});
