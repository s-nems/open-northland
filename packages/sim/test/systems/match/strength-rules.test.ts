import { describe, expect, it } from 'vitest';
import {
  aiRulesCover,
  CustomRules,
  Health,
  Owner,
  STANDARD_RULE_PCT,
  unitDamagePct,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { HUMAN_HITPOINTS } from '../../../src/systems/index.js';
import { testContent } from '../../fixtures/content.js';

const SEAT = 1;
const VIKING = 1;
const WOODCUTTER = 1;
const AI_DAMAGE_PCT = 200;
const PLAYER_DAMAGE_PCT = 50;
const AI_HITPOINTS_PCT = 300;
const PLAYER_HITPOINTS_PCT = 50;
const HALF = 2;
/** A step heals a wounded settler a little, so the kept fraction is read to two places. */
const FRACTION_DIGITS = 2;

function seatSettler(sim: Simulation): Entity {
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 2, tribe: VIKING, owner: SEAT });
  sim.step();
  const [e] = [...sim.world.canonicalQuery(Owner)];
  if (e === undefined) throw new Error('no settler spawned');
  return e;
}

function setControl(sim: Simulation, enabled: boolean): void {
  sim.enqueueSetup({
    kind: 'setAiControl',
    player: SEAT,
    enabled,
    computerEnabled: false,
    mapAiEnabled: false,
  });
  sim.step();
}

function expectHalfOf(sim: Simulation, e: Entity, pool: number): void {
  const health = sim.world.get(e, Health);
  expect(health.max).toBe(pool);
  expect(health.hitpoints / health.max).toBeCloseTo(1 / HALF, FRACTION_DIGITS);
}

describe('the AI match rules follow the seat control', () => {
  it("moves a seat's damage and pools to the side that controls it now, keeping each unit's health fraction", () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    sim.enqueueSetup({
      kind: 'setCustomRules',
      aiDamagePct: AI_DAMAGE_PCT,
      playerDamagePct: PLAYER_DAMAGE_PCT,
      aiHitpointsPct: AI_HITPOINTS_PCT,
      playerHitpointsPct: PLAYER_HITPOINTS_PCT,
      aiSeats: [],
    });
    const e = seatSettler(sim);
    const playerPool = (HUMAN_HITPOINTS * PLAYER_HITPOINTS_PCT) / STANDARD_RULE_PCT;
    const aiPool = (HUMAN_HITPOINTS * AI_HITPOINTS_PCT) / STANDARD_RULE_PCT;
    sim.world.mut(e, Health).hitpoints = playerPool / HALF;

    setControl(sim, true);
    expect(aiRulesCover(sim.world, SEAT)).toBe(true);
    expect(unitDamagePct(sim.world, SEAT)).toBe(AI_DAMAGE_PCT);
    expectHalfOf(sim, e, aiPool);

    setControl(sim, false);
    expect(aiRulesCover(sim.world, SEAT)).toBe(false);
    expect(unitDamagePct(sim.world, SEAT)).toBe(PLAYER_DAMAGE_PCT);
    expectHalfOf(sim, e, playerPool);
  });

  it('leaves a seat set up as a machine as it is', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    sim.enqueueSetup({ kind: 'setCustomRules', aiHitpointsPct: AI_HITPOINTS_PCT, aiSeats: [SEAT] });
    const e = seatSettler(sim);
    const before = { ...sim.world.get(e, Health) };
    setControl(sim, true);
    expect(sim.world.get(e, Health)).toEqual(before);
  });

  it('writes no rules into a world on the standard rules', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = seatSettler(sim);
    setControl(sim, true);
    expect(sim.world.lowestEntityWith(CustomRules)).toBeNull();
    expect(sim.world.get(e, Health)).toEqual({ hitpoints: HUMAN_HITPOINTS, max: HUMAN_HITPOINTS });
  });
});
