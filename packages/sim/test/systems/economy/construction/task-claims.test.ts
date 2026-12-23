import { describe, expect, it } from 'vitest';
import { Stockpile, UnderConstruction } from '../../../../src/components/index.js';
import { type Fixed, Simulation } from '../../../../src/index.js';
import { ConstructionTaskClaims } from '../../../../src/systems/settlers/drives/economy/construction-task-claims.js';
import { collectSupplyTally, deliveredConstructionFraction } from '../../../../src/systems/stores/index.js';
import { constructionContent, ctxOf, grassMap, HOUSE, STONE, siteAt } from './system/support.js';

describe('construction task claims', () => {
  it('hands out no more hammer strikes than the delivered material can absorb', () => {
    const sim = new Simulation({ seed: 1, content: constructionContent(), map: grassMap(12, 4) });
    const site = siteAt(sim, HOUSE, 6, 1);
    sim.world.mut(site, Stockpile).amounts.set(STONE, 2);
    const delivered = deliveredConstructionFraction(sim.world, ctxOf(sim), site);
    // One quantum short of the delivered cap leaves exactly one strike.
    sim.world.mut(site, UnderConstruction).labor = (delivered - 1) as Fixed;
    const claims = new ConstructionTaskClaims(sim.world, ctxOf(sim), collectSupplyTally(sim.world));

    expect(claims.hasHammerClaim(site)).toBe(false);
    expect(claims.claimHammer(site)).toBe(true);
    expect(claims.hasHammerClaim(site)).toBe(true);
    expect(claims.hasHammerWork(site)).toBe(false);
    expect(claims.claimHammer(site)).toBe(false);
  });
});
