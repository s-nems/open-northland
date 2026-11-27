import { describe, expect, it } from 'vitest';
import { createDismissedHints, type HintStorage } from '../../../../src/entries/editor/help/dismissed.js';

/** A storage of one viewer's browser, holding `stored` under every key. */
function storage(stored: string | null = null) {
  const kept = new Map<string, string>();
  const box: HintStorage & { readonly kept: Map<string, string> } = {
    kept,
    getItem: (key) => kept.get(key) ?? stored,
    setItem: (key, value) => void kept.set(key, value),
  };
  return box;
}

const throwing: HintStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('the hint cards a viewer dismissed', () => {
  it('stay dismissed for the next page of the same browser, and all come back together', () => {
    const browser = storage();
    const first = createDismissedHints(browser);
    first.dismiss('terrain');
    first.dismiss('check');
    const next = createDismissedHints(browser);
    expect([next.has('terrain'), next.has('check'), next.has('objects')]).toEqual([true, true, false]);
    next.clear();
    expect(createDismissedHints(browser).has('terrain')).toBe(false);
  });

  it('read a stored value that is not a list of stages as nothing dismissed', () => {
    for (const forged of ['{"terrain":true}', 'not json', '"terrain"', '[1, null, "rules", "TERRAIN"]'])
      expect(createDismissedHints(storage(forged)).has('terrain')).toBe(false);
    expect(createDismissedHints(storage('["players", 7, "unknown"]')).has('players')).toBe(true);
  });

  it('keep a dismissal for the page where the storage is blocked or missing', () => {
    for (const blocked of [throwing, undefined]) {
      const hints = createDismissedHints(blocked);
      hints.dismiss('objects');
      expect(hints.has('objects')).toBe(true);
    }
  });
});
