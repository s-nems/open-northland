import { describe, expect, it } from 'vitest';
import { aiControlEntity, ComputerStrategy, MILITARY_PLANS } from '../../../../src/components/index.js';
import { Simulation } from '../../../../src/index.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../src/systems/ai-shared/cadence.js';
import {
  ordersFor,
  POSTURE_REVIEW_EVERY_DECISIONS,
  type PostureInputs,
  PREPARE_LEAD_TICKS,
  selectPosture,
} from '../../../../src/systems/computer-player/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { makeAiSeat, placeHq, SEAT } from '../support.js';

const TARGET = 1;
/** The target owner's believed points the ratio cases weigh against. */
const ENEMY_POINTS = 100;

/** A seat with an army of `own` points, a target owner of {@link ENEMY_POINTS}, and nothing else. */
function inputs(own: number, overrides: Partial<PostureInputs> = {}): PostureInputs {
  return {
    ownPoints: own,
    ownMen: 0,
    targetOwner: TARGET,
    targetOverSea: false,
    targetPoints: ENEMY_POINTS,
    strongestPoints: ENEMY_POINTS,
    threatInTicks: null,
    underAttack: false,
    raidTargetKnown: false,
    holdAimed: false,
    ...overrides,
  };
}

describe('military plan', () => {
  it('is drawn once at the first strategy step and kept through every review and a save', () => {
    const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(64, 32) });
    makeAiSeat(sim, SEAT);
    placeHq(sim);
    sim.step();
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no carrier');
    const first = sim.world.tryGet(carrier, ComputerStrategy)?.military;
    expect(MILITARY_PLANS).toContain(first?.plan);
    // Another plan than the draw, so a redraw would show.
    const other = MILITARY_PLANS.find((plan) => plan !== first?.plan) ?? 'balanced';
    sim.world.mut(carrier, ComputerStrategy).military.plan = other;
    for (let i = 0; i < 2 * POSTURE_REVIEW_EVERY_DECISIONS * COMPUTER_DECISION_INTERVAL_TICKS; i++)
      sim.step();
    expect(sim.world.tryGet(carrier, ComputerStrategy)?.military.plan).toBe(other);
  });
});

describe('military posture', () => {
  it('prepares inside the lead time of a forecast attack and not outside it', () => {
    const strong = 2 * ENEMY_POINTS;
    const inside = selectPosture('balanced', inputs(strong, { threatInTicks: PREPARE_LEAD_TICKS }), null);
    expect(inside.posture).toBe('prepare');
    expect(inside.evidence).toContain('forecastThreat');
    const outside = selectPosture(
      'balanced',
      inputs(strong, { threatInTicks: PREPARE_LEAD_TICKS + 1 }),
      null,
    );
    expect(outside.posture).toBe('attack');
    expect(outside.evidence).not.toContain('forecastThreat');
    // A stronger enemy far off does not hide the forecast; a raid on the settlement does.
    const weak = { threatInTicks: 0, strongestPoints: 2 * strong };
    expect(selectPosture('balanced', inputs(strong, weak), null).posture).toBe('prepare');
    expect(selectPosture('balanced', inputs(strong, { ...weak, underAttack: true }), null).posture).toBe(
      'defend',
    );
  });

  it('defends under a raid and against a clearly stronger enemy', () => {
    expect(selectPosture('aggressive', inputs(2 * ENEMY_POINTS, { underAttack: true }), null).posture).toBe(
      'defend',
    );
    expect(selectPosture('aggressive', inputs(ENEMY_POINTS / 2), null).posture).toBe('defend');
  });

  it('sends no wave and holds the army home while it defends or prepares', () => {
    for (const plan of MILITARY_PLANS) {
      for (const posture of ['defend', 'prepare'] as const) {
        expect(ordersFor(plan, posture)).toEqual(
          expect.objectContaining({ launchRatio: null, holdHome: true }),
        );
      }
    }
  });

  it('never attacks with no army, even against a target taken at parity', () => {
    // An enemy the seat knows nothing of is believed as strong as the seat: zero against zero.
    const blind = inputs(0, { targetPoints: 0, strongestPoints: null });
    expect(selectPosture('aggressive', blind, null).posture).toBe('prepare');
    expect(selectPosture('balanced', blind, 'attack').posture).toBe('prepare');
  });
});
