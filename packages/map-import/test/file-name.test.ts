import { describe, expect, it } from 'vitest';
import { safeFileStem } from '../src/file-name.js';

describe('a safe file name', () => {
  it('is NFC, cut at its length with the dots and spaces the cut leaves at its end dropped', () => {
    expect(safeFileStem('Cafe\u0301 1.0')).toBe('Caf\u00e9 1.0');
    expect(safeFileStem('abc. def', 5)).toBe('abc');
    expect(safeFileStem('..\u0007..', 10)).toBe('');
    expect(safeFileStem('nul', 10)).toBe('nul_');
  });
});
