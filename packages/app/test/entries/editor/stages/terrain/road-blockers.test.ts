import { describe, expect, it } from 'vitest';
import { roadBlockersText } from '../../../../../src/entries/editor/stages/terrain/road-blockers.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

describe("the road's blockers", () => {
  it('names the kinds a stroke counted with their counts, and for the legend every kind', async () => {
    const { road } = (await loadEditorMessages('pol')).terrain;
    expect(
      roadBlockersText(
        road,
        new Map([
          ['building', 1],
          ['plant', 8],
        ]),
      ),
    ).toBe('drzewa i rośliny (8), budynki (1)');
    expect(roadBlockersText(road, null)).toBe(
      'drzewa i rośliny, złoża, budynki, inne przeszkody i skraj mapy',
    );
  });
});
