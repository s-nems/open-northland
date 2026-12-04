import { describe, expect, it } from 'vitest';
import { customRulesPatch, STANDARD_CUSTOM_RULES } from '../../src/index.js';

const AI_SEATS = [1, 3];
const NEEDS_RATE = 150;
const POPULATION = 250;

describe('the custom rules a world is set up with', () => {
  it('name only the rules the session changes, with the machine seats, and nothing for the standard game', () => {
    expect(customRulesPatch(STANDARD_CUSTOM_RULES, AI_SEATS)).toBeNull();
    expect(
      customRulesPatch(
        { ...STANDARD_CUSTOM_RULES, needsRate: NEEDS_RATE, populationLimit: POPULATION, buildingCost: 10 },
        AI_SEATS,
      ),
    ).toEqual({
      needsRatePct: NEEDS_RATE,
      populationLimit: POPULATION,
      buildingCostFactor: 10,
      aiSeats: AI_SEATS,
    });
  });
});
