import type { Command } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { assistantCountersSeam } from '../../../src/view/assistant/counters.js';

/** The seam between the assistant window's counters and the sim's `setAssistantCounter` command. */

const ZERO = { value: 0, infinite: false };

function simCounters(overrides: Partial<Record<string, { value: number; infinite: boolean }>> = {}) {
  return {
    assistantCounters: () => ({
      extraWomen: ZERO,
      extraMen: ZERO,
      trainSoldiers: ZERO,
      trainSword: ZERO,
      trainSpear: ZERO,
      trainBow: ZERO,
      ...overrides,
    }),
  };
}

describe('assistantCountersSeam', () => {
  it('writes one absolute command carrying the seat and the counter', () => {
    const sent: Command[] = [];
    const seam = assistantCountersSeam(
      simCounters(),
      () => 2,
      (c) => sent.push(c),
    );
    expect(seam.set('trainBow', { value: 7, infinite: true })).toBe(true);
    expect(sent).toEqual([
      { kind: 'setAssistantCounter', player: 2, counter: 'trainBow', value: 7, infinite: true },
    ]);
  });
});
