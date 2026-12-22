import { QUICKSAVE_SLOT } from '@open-northland/client-shell/runtime/save-load/quicksave-slot';
import { describe, expect, it } from 'vitest';
import {
  autoSaveName,
  displayNameOf,
  MAX_SAVE_NAME_LENGTH,
  sanitizedSaveName,
} from '../../../../src/view/runtime/save-load/list-model.js';

const BEL = String.fromCharCode(7);

describe('sanitizedSaveName', () => {
  it('replaces forbidden filename characters and strips control characters', () => {
    expect(sanitizedSaveName('przed atakiem')).toBe('przed atakiem');
    expect(sanitizedSaveName('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j');
    expect(sanitizedSaveName(`ok${BEL}name`)).toBe('okname');
  });

  it('trims, caps the length, and refuses an empty result', () => {
    expect(sanitizedSaveName('  x  ')).toBe('x');
    expect(sanitizedSaveName('y'.repeat(200))).toHaveLength(MAX_SAVE_NAME_LENGTH);
    expect(sanitizedSaveName('')).toBeNull();
    expect(sanitizedSaveName('   ')).toBeNull();
    expect(sanitizedSaveName(BEL)).toBeNull();
  });
});

describe('save file suffixes', () => {
  it("names the reserved quicksave slot's file without its slash", () => {
    expect(displayNameOf(QUICKSAVE_SLOT)).toBe('Quicksave');
  });
});

describe('autoSaveName', () => {
  it('numbers past the list size and skips taken names', () => {
    expect(autoSaveName('Zapis {n}', [])).toBe('Zapis 1');
    expect(autoSaveName('Zapis {n}', ['Zapis 1', 'przed atakiem'])).toBe('Zapis 3');
    expect(autoSaveName('Zapis {n}', ['Zapis 2'])).toBe('Zapis 3');
  });
});
