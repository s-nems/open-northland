import { mapItem } from '@open-northland/content/map-source/listing';
import { describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { cardMapOf } from '../../../../src/entries/main-menu/network/map-pick.js';

const map = (id: string) => mapItem({ id, name: { pol: id }, fingerprint: TINY_FINGERPRINT, minimap: false });
const draft = (id: string) => ({ ...map(id), refused: { kind: 'newer', release: '0.9.0' } as const });

describe("the room card's map", () => {
  it('takes the map picked before, else the first, and never one the game will not play', () => {
    const maps = [draft('a'), map('b'), draft('c'), map('d')];
    expect(cardMapOf(maps, 'd')?.id).toBe('d');
    expect(cardMapOf(maps, 'c')?.id).toBe('b');
    expect(cardMapOf(maps, null)?.id).toBe('b');
    expect(cardMapOf([draft('a')], 'a')).toBeNull();
  });
});
