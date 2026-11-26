import { describe, expect, it } from 'vitest';
import { freeId, freeLabel } from '../../src/model/ids.js';

describe('new ids and names', () => {
  it('numbers a new thing after the largest taken number, from 1 when none is taken', () => {
    expect(freeId('r', ['r0', 'r12', 'r3'])).toBe('r13');
    expect(freeId('sq', [])).toBe('sq1');
  });

  it('has no number left past nine digits', () => {
    expect(freeId('f', ['f999999999'])).toBeNull();
    expect(freeId('f', ['f999999998'])).toBe('f999999999');
  });

  it('proposes the first name from the count on that nothing holds', () => {
    const label = (n: number) => `Trybut ${n}`;
    expect(freeLabel([{ label: 'Trybut 2' }, {}], label)).toBe('Trybut 3');
    expect(freeLabel([], label)).toBe('Trybut 1');
  });
});
