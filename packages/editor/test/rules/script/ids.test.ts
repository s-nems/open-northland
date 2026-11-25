import { describe, expect, it } from 'vitest';
import { nextId } from '../../../src/rules/script/ids.js';

describe('new ids', () => {
  it('numbers a new thing after the largest taken number, from 1 when none is taken', () => {
    expect(nextId('r', ['r0', 'r12', 'r3'])).toBe('r13');
    expect(nextId('sq', [])).toBe('sq1');
  });

  it('refuses a number past nine digits', () => {
    expect(() => nextId('f', ['f999999999'])).toThrow(RangeError);
  });
});
