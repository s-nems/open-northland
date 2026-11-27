import { describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { subMapName } from '../../../../src/entries/editor/sub-maps/name.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

describe("a sub-map's name", () => {
  it('is its title, two of one title told apart by their place, and none for a sub-map the map lacks', async () => {
    const apart = (await loadEditorMessages('pol')).rules.slots.subMapApart;
    const { meta } = openedFixture().map;
    const [listed] = meta.subMaps;
    if (listed === undefined) throw new Error('the fixture lists a sub-map');
    const twice = { subMaps: [listed, { ...listed, id: 's2' as const }] };
    expect(subMapName(meta, SUB_MAP, 'pol', apart)).toBe('Jaskinia');
    expect([SUB_MAP, 's2'].map((id) => subMapName(twice, id, 'pol', apart))).toEqual([
      'Jaskinia (mapa podrzędna 1)',
      'Jaskinia (mapa podrzędna 2)',
    ]);
    expect(subMapName(meta, 's9', 'pol', apart)).toBeUndefined();
  });
});
