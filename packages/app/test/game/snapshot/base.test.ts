import { components, Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { customRulesIn } from '../../../src/game/snapshot/index.js';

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
