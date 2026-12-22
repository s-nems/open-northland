import { describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { worldNamesOf, worldTokenOf } from '../../../../src/view/runtime/save-load/world-names.js';

describe('worldNamesOf', () => {
  const worldName = worldNamesOf([
    {
      id: 'twierdza',
      name: { pol: 'Twierdza na wzgórzu', eng: 'Hilltop Fortress' },
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
    },
    { id: 'nameless', fingerprint: TINY_FINGERPRINT, minimap: false },
  ]);

  it('joins map ids to index display names and passes unknown or nameless ids through', () => {
    expect(worldName('twierdza')).toBe('Twierdza na wzgórzu');
    expect(worldName('nameless')).toBe('nameless');
    expect(worldName('SomeMapId')).toBe('SomeMapId');
    expect(worldName(null)).toBeNull();
  });

  it("names a sub-map's world by the title its saves recorded, else by its map", () => {
    const token = worldTokenOf({ mapId: 'twierdza', subMapId: 's2' });
    expect(token).toBe('twierdza.sub-s2');
    expect(worldName(token, { pol: 'Lochy', eng: 'Dungeon' })).toBe('Lochy');
    expect(worldName(token)).toBe('Twierdza na wzgórzu');
    expect(worldTokenOf({ mapId: 'twierdza', subMapId: null })).toBe('twierdza');
  });
});
