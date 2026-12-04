import { describe, expect, it } from 'vitest';
import { setCustomRules, UnderConstruction } from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { ONE, Simulation } from '../../../../../src/index.js';
import { advanceConstructionLabor } from '../../../../../src/systems/economy/construction.js';
import { constructionBillOf, razeSalvageOf, stockCapacity } from '../../../../../src/systems/index.js';
import {
  constructionContent,
  ctxOf,
  HOME_L0,
  HOUSE,
  levelChainContent,
  placeBuiltHome,
  placeSite,
  STONE,
  WOOD,
} from './support.js';

/** A building cost factor a host may pick, and the dearest one. */
const TRIPLE_COST = 3;
const TENFOLD_COST = 10;

/** Bare-handed swings until `site`, holding its whole bill, is fully hammered. */
function swingsToFinish(sim: Simulation, site: Entity): number {
  const novice = sim.world.create();
  let swings = 0;
  while (sim.world.get(site, UnderConstruction).labor < ONE) {
    advanceConstructionLabor(sim.world, ctxOf(sim), site, novice);
    swings += 1;
  }
  return swings;
}

describe('constructionSystem - the building cost factor', () => {
  it('multiplies a site bill, which is also the room its hold has for each good', () => {
    const sim = new Simulation({ seed: 1, content: constructionContent() });
    setCustomRules(sim.world, { buildingCostFactor: TRIPLE_COST });
    const site = placeSite(sim, HOUSE);
    expect(constructionBillOf(sim.world, ctxOf(sim), site)).toEqual([
      { goodType: STONE, amount: 2 * TRIPLE_COST },
      { goodType: WOOD, amount: 1 * TRIPLE_COST },
    ]);
    expect(stockCapacity(sim.world, ctxOf(sim), site, STONE)).toBe(2 * TRIPLE_COST);
  });

  it('multiplies an upgrade bill, so the upgrade seeds and asks for the scaled amount', () => {
    const sim = new Simulation({ seed: 1, content: levelChainContent() });
    setCustomRules(sim.world, { buildingCostFactor: TRIPLE_COST });
    // The L0->L1 bill is 2 stone, 6 at the factor.
    const home = placeBuiltHome(sim, HOME_L0, 0, { [STONE]: 10 });
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: home });
    sim.step();
    expect(constructionBillOf(sim.world, ctxOf(sim), home)).toEqual([
      { goodType: STONE, amount: 2 * TRIPLE_COST },
    ]);
  });

  it('takes the factor times the swings, with no extra ones from rounding', () => {
    const standard = new Simulation({ seed: 1, content: constructionContent() });
    const standardSwings = swingsToFinish(standard, placeSite(standard, HOUSE, { [STONE]: 2, [WOOD]: 1 }));
    const dear = new Simulation({ seed: 1, content: constructionContent() });
    setCustomRules(dear.world, { buildingCostFactor: TENFOLD_COST });
    const dearSite = placeSite(dear, HOUSE, { [STONE]: 2 * TENFOLD_COST, [WOOD]: TENFOLD_COST });
    const dearSwings = swingsToFinish(dear, dearSite);
    // The standard step's truncation costs the standard game part of one swing; the factor never adds to it.
    expect(dearSwings).toBeLessThanOrEqual(standardSwings * TENFOLD_COST);
    expect(dearSwings).toBeGreaterThan((standardSwings - 1) * TENFOLD_COST);
  });

  it('salvages half of the scaled bill, rounded up', () => {
    const sim = new Simulation({ seed: 1, content: constructionContent() });
    setCustomRules(sim.world, { buildingCostFactor: TRIPLE_COST });
    const house = placeBuiltHome(sim, HOUSE, 0);
    expect(razeSalvageOf(sim.world, ctxOf(sim), house)).toEqual([
      { goodType: STONE, amount: TRIPLE_COST },
      { goodType: WOOD, amount: Math.ceil(TRIPLE_COST / 2) },
    ]);
  });
});
