import { describe, expect, it } from 'vitest';
import { segmentView } from '../../../../src/hud/dom/parts/segmented.js';

describe('a segmented option', () => {
  it('keeps the name its words give it, the tooltip describing it, and takes the tooltip as the name of a symbol', () => {
    expect(segmentView({ label: 'Raz', tooltip: 'Po zadziałaniu reguła się wyłącza.' }, true)).toMatchObject({
      text: 'Raz',
      tip: 'Po zadziałaniu reguła się wyłącza.',
      ariaLabel: null,
    });
    expect(segmentView({ label: '∞', tooltip: 'Bez limitu tempa' }, false).ariaLabel).toBe(
      'Bez limitu tempa',
    );
    expect(segmentView({ label: 'Raz' }, false).ariaLabel).toBeNull();
  });
});
