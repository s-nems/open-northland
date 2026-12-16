import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { BUILDING_FARM, BUILDING_HEADQUARTERS, GOOD_WOOD } from '@open-northland/content/catalog/ids/index';
import { constructionBillForType } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { placeBuiltSandboxBuilding, placeSandboxSite } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { buildUnitPanelModel } from '../../../../src/hud/details-panel/index.js';
import { createSceneSim } from '../../../../src/scenes/index.js';
import { ctxOf } from '../../../support/sandbox.js';

/** A storage factor the lobby offers. */
const STORAGE_FACTOR = 3;
/** A building cost factor the lobby offers. */
const COST_FACTOR = 5;

describe('the stock rows of a building panel', () => {
  it('size a storehouse slot by the storage factor the sim plays', () => {
    let hq = -1;
    const sim = createSceneSim({
      seed: 1,
      terrain: grassTerrain(24, 16),
      build: (s) => {
        hq = placeBuiltSandboxBuilding(s, BUILDING_HEADQUARTERS, 12, 6, HUMAN_PLAYER);
      },
    });
    sim.enqueueSetup({ kind: 'setStorageCapacity', factor: STORAGE_FACTOR });
    sim.step();
    const model = buildUnitPanelModel(sim.snapshot(), new Set([hq]), ctxOf(sim));
    if (model.kind !== 'building') throw new Error('expected a building model');
    const declared =
      sim.content.buildings
        .find((b) => b.typeId === BUILDING_HEADQUARTERS)
        ?.stock.find((slot) => slot.goodType === GOOD_WOOD)?.capacity ?? 0;
    expect(declared).toBeGreaterThan(0);
    expect(model.stock.find((row) => row.goodType === GOOD_WOOD)?.capacity).toBe(STORAGE_FACTOR * declared);
  });
});

describe('the construction rows of a site panel', () => {
  it('ask for the bill the building cost factor charges', () => {
    let site = -1;
    const sim = createSceneSim({
      seed: 1,
      terrain: grassTerrain(24, 16),
      build: (s) => {
        site = placeSandboxSite(s, BUILDING_FARM, 12, 6, HUMAN_PLAYER);
      },
    });
    sim.enqueueSetup({ kind: 'setCustomRules', buildingCostFactor: COST_FACTOR });
    sim.step();
    const model = buildUnitPanelModel(sim.snapshot(), new Set([site]), ctxOf(sim));
    if (model.kind !== 'building') throw new Error('expected a building model');
    const bill = constructionBillForType(sim.content.buildings, BUILDING_FARM);
    expect(bill.length).toBeGreaterThan(0);
    expect(model.construction?.rows.map((row) => [row.goodType, row.needed])).toEqual(
      bill.map((line) => [line.goodType, line.amount * COST_FACTOR]),
    );
  });
});
