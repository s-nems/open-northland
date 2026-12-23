import { describe, expect, it } from 'vitest';
import { filterChoiceOf, filterPatchFor } from '../../src/settings/graphics-tab.js';
import { defaultSettings } from '../../src/settings/store.js';

// The control is built from these two, so they carry its whole contract without needing a DOM.
describe('original art filter control', () => {
  it('keeps the stored scaler when the player picks Off, so turning it back on restores their choice', () => {
    const stored = { ...defaultSettings(), enhancedSampling: true, pixelArtScaler: 'xbrz' } as const;
    const off = { ...stored, ...filterPatchFor('off') };
    expect(off.pixelArtScaler).toBe('xbrz');
    expect(off.enhancedSampling).toBe(false);
    expect(filterChoiceOf({ ...off, ...filterPatchFor('xbrz') })).toBe('xbrz');
  });
});
