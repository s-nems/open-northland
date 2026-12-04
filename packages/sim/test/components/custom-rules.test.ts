import { describe, expect, it } from 'vitest';
import {
  buildingCostFactor,
  MAX_DAMAGE_PCT,
  needsRatePct,
  populationLimit,
  STANDARD_RULE_FACTOR,
  STANDARD_RULE_PCT,
  unitDamagePct,
  unitHitpointsPct,
} from '../../src/components/index.js';
import { Simulation } from '../../src/index.js';
import { testContent } from '../fixtures/content.js';
import { grassMap } from '../systems/economy/production/producer-supply/support.js';

const AI_SEAT = 1;
const PLAYER_SEAT = 0;
const AI_DAMAGE_PCT = 250;
const PLAYER_HITPOINTS_PCT = 40;
const NEEDS_RATE_PCT = 150;
const POPULATION = 120;

function simWith(...patches: Parameters<Simulation['enqueueSetup']>[0][]): Simulation {
  const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 1) });
  for (const patch of patches) sim.enqueueSetup(patch);
  sim.step();
  return sim;
}

describe('the custom match rules', () => {
  it('apply each valid field of a change and skip a bad one alone', () => {
    const sim = simWith(
      { kind: 'setCustomRules', needsRatePct: NEEDS_RATE_PCT, buildingCostFactor: 0.5 },
      // Past its cap: skipped, while the population limit beside it still lands.
      { kind: 'setCustomRules', aiDamagePct: MAX_DAMAGE_PCT + 1, populationLimit: POPULATION },
    );
    expect(needsRatePct(sim.world)).toBe(NEEDS_RATE_PCT);
    expect(populationLimit(sim.world)).toBe(POPULATION);
    expect(buildingCostFactor(sim.world)).toBe(STANDARD_RULE_FACTOR);
    expect(unitDamagePct(sim.world, AI_SEAT)).toBe(STANDARD_RULE_PCT);
  });

  it('give the AI rules to the seats set as machine players and the player rules to the rest', () => {
    const sim = simWith({
      kind: 'setCustomRules',
      aiDamagePct: AI_DAMAGE_PCT,
      playerHitpointsPct: PLAYER_HITPOINTS_PCT,
      aiSeats: [AI_SEAT],
    });
    expect(unitDamagePct(sim.world, AI_SEAT)).toBe(AI_DAMAGE_PCT);
    expect(unitDamagePct(sim.world, PLAYER_SEAT)).toBe(STANDARD_RULE_PCT);
    expect(unitHitpointsPct(sim.world, PLAYER_SEAT)).toBe(PLAYER_HITPOINTS_PCT);
    expect(unitHitpointsPct(sim.world, AI_SEAT)).toBe(STANDARD_RULE_PCT);
    // An ownerless creature plays the standard game under both.
    expect(unitDamagePct(sim.world, undefined)).toBe(STANDARD_RULE_PCT);
  });
});
