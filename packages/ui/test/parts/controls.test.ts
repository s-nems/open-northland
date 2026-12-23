import { PRODUCTION_COUNT_MAX, PRODUCTION_UNLIMITED } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { COUNTER_TENS_STEP, counterModifiers, counterStep, counterText } from '../../src/parts/counter.js';

/** The production counter's range: 0 stops, the finite counts count down, the sentinel never stops. */
const RANGE = { max: PRODUCTION_COUNT_MAX, unlimited: PRODUCTION_UNLIMITED };
const PLAIN = { jump: false, tens: false };
const JUMP = { jump: true, tens: false };
const TENS = { jump: false, tens: true };

describe('the counter part', () => {
  it('wraps − at zero to unlimited and steps − from unlimited to the finite top', () => {
    expect(counterStep(RANGE, 0, -1, PLAIN)).toBe(RANGE.unlimited);
    expect(counterStep(RANGE, RANGE.unlimited, -1, PLAIN)).toBe(RANGE.max);
  });

  it('reaches unlimited past the finite top and wraps back to 0 from it', () => {
    expect(counterStep(RANGE, RANGE.max, 1, PLAIN)).toBe(RANGE.unlimited);
    expect(counterStep(RANGE, RANGE.unlimited, 1, PLAIN)).toBe(0);
  });

  it('steps by tens with the tens key, clamped to the finite range and wrapping at its ends', () => {
    expect(counterStep(RANGE, 30, 1, TENS)).toBe(30 + COUNTER_TENS_STEP);
    expect(counterStep(RANGE, 30, -1, TENS)).toBe(30 - COUNTER_TENS_STEP);
    expect(counterStep(RANGE, 95, 1, TENS)).toBe(RANGE.max);
    expect(counterStep(RANGE, 5, -1, TENS)).toBe(0);
    expect(counterStep(RANGE, RANGE.max, 1, TENS)).toBe(RANGE.unlimited);
    expect(counterStep(RANGE, 0, -1, TENS)).toBe(RANGE.unlimited);
    expect(counterStep(RANGE, RANGE.unlimited, -1, TENS)).toBe(RANGE.max);
    expect(counterStep(RANGE, RANGE.unlimited, 1, TENS)).toBe(0);
  });

  it('clamps a range without unlimited at both ends and never shows ∞', () => {
    const reserve = { max: 100 };
    expect(counterStep(reserve, 0, -1, PLAIN)).toBe(0);
    expect(counterStep(reserve, reserve.max, 1, PLAIN)).toBe(reserve.max);
    expect(counterStep(reserve, 95, 1, TENS)).toBe(reserve.max);
    expect(counterStep(reserve, 4, 1, JUMP)).toBe(reserve.max);
    expect(counterStep(reserve, 4, -1, JUMP)).toBe(0);
    expect(counterText(reserve, 0)).toBe('0');
  });

  it('reads Ctrl or Cmd as the jump and Shift as the tens', () => {
    const click = (mods: Partial<MouseEvent>): MouseEvent =>
      ({ shiftKey: false, ctrlKey: false, metaKey: false, ...mods }) as MouseEvent;
    expect(counterModifiers(click({ ctrlKey: true }))).toEqual(JUMP);
    expect(counterModifiers(click({ metaKey: true }))).toEqual(JUMP);
    expect(counterModifiers(click({ shiftKey: true }))).toEqual(TENS);
  });
});
