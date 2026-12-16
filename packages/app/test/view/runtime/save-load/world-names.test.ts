import { describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import {
  worldNameIndex,
  worldNamesOf,
  worldTokenOf,
} from '../../../../src/view/runtime/save-load/world-names.js';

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

  it('names a map in the given language', () => {
    const english = worldNamesOf(
      [
        {
          id: 'twierdza',
          name: { pol: 'Twierdza', eng: 'Fortress' },
          fingerprint: TINY_FINGERPRINT,
          minimap: false,
        },
      ],
      'eng',
    );
    expect(english('twierdza')).toBe('Fortress');
  });

  it("names a sub-map's world by the title its saves recorded, else by its map", () => {
    const token = worldTokenOf({ mapId: 'twierdza', subMapId: 's2' });
    expect(token).toBe('twierdza.sub-s2');
    expect(worldName(token, { pol: 'Lochy', eng: 'Dungeon' })).toBe('Lochy');
    expect(worldName(token)).toBe('Twierdza na wzgórzu');
    expect(worldTokenOf({ mapId: 'twierdza', subMapId: null })).toBe('twierdza');
  });

  it('resolves scene tokens to localized titles, falling back to the scene id', () => {
    expect(worldName('scene:sandbox')).toBe('Otwarty sandbox');
    expect(worldName('scene:no-such-scene')).toBe('no-such-scene');
  });
});

// Node has no server behind `/maps-index.json`, so the fetched listing degrades to empty pass-through.
describe('worldNameIndex', () => {
  it('degrades to token pass-through without a served maps index', async () => {
    const worldName = await worldNameIndex();
    expect(worldName('SomeMapId')).toBe('SomeMapId');
    expect(worldName('scene:sandbox')).toBe('Otwarty sandbox');
  });
});
