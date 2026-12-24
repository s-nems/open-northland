import { describe, expect, it } from 'vitest';
import {
  HUMAN_HITPOINTS,
  personHitpoints,
  unitHitpoints,
} from '../../../src/systems/lifecycle/unit-health.js';
import { aiContent } from '../../fixtures/ai-content.js';

describe('person hit points', () => {
  it('reads the map pool from a civilization people and falls back to the common pool', () => {
    const content = aiContent();
    expect(personHitpoints(content)).toBe(HUMAN_HITPOINTS);
    const mapped = {
      ...content,
      tribes: content.tribes.map((tribe) =>
        tribe.kind === 'civilization' && tribe.typeId === 1 ? { ...tribe, hitpoints: 7000 } : tribe,
      ),
    };
    expect(personHitpoints(mapped)).toBe(7000);
    expect(unitHitpoints(mapped, undefined)).toBe(7000);
  });
});
