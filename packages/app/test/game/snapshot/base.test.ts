import { components, fx, type SettlerNeedsView, Simulation, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { customRulesIn, type SnapshotEntity, settlerNeedsOf } from '../../../src/game/snapshot/index.js';

const NEEDS_RATE_PCT = 150;
const AI_SEAT = 1;

describe('customRulesIn', () => {
  it('reads the standard game from a world that set no rule, and the rules a world set', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    sim.step();
    expect(customRulesIn(sim.snapshot())).toEqual(components.standardCustomRules());
    sim.enqueueSetup({ kind: 'setCustomRules', needsRatePct: NEEDS_RATE_PCT, aiSeats: [AI_SEAT] });
    sim.step();
    expect(customRulesIn(sim.snapshot())).toEqual({
      ...components.standardCustomRules(),
      needsRatePct: NEEDS_RATE_PCT,
      aiSeats: 1 << AI_SEAT,
    });
  });
});

describe('settlerNeedsOf', () => {
  it('derives a bar at the rate the sim stored with it', () => {
    const slowPct = 10;
    const readAt = 1000;
    const stored: SettlerNeedsView = {
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
      asOf: 0,
      drain: 'body',
      drainPct: slowPct,
    };
    const entity = { id: 1, components: { SettlerNeeds: stored } } as unknown as SnapshotEntity;
    const hunger = systems.needLevel(stored, 'hunger', readAt);
    expect(hunger).toBeLessThan(systems.needLevel({ ...stored, drainPct: undefined }, 'hunger', readAt));
    expect(settlerNeedsOf(entity, readAt)?.hunger).toBe(hunger);
  });
});
