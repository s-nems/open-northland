import type { RoughnessException } from '@open-northland/editor/terrain';
import { describe, expect, it } from 'vitest';
import type { Hex } from '../../../../../src/entries/editor/layers/hexes.js';
import { type CellTint, hexLineText } from '../../../../../src/entries/editor/shell/status/hex-line.js';
import type { HexNames } from '../../../../../src/entries/editor/view/hex-names.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const BARRACKS = 3;
const SWORDSMAN = 4;
const TREE = 5;
const AT = { col: 224, row: 264 };

/** The ground is meadow, deep water at row 0. */
const NAMES: HexNames = {
  thing: (taker) => {
    if (taker.kind === 'landscape') return null;
    if (taker.id === BARRACKS) return { name: 'Koszary', owner: 1 };
    if (taker.id === TREE) return { name: 'Drzewo', owner: null };
    return taker.id === SWORDSMAN ? { name: 'Miecznik', owner: 1 } : null;
  },
  kind: () => 'other',
  graphic: () => null,
  ground: (_hx, hy) => (hy === 0 ? 'Głęboka woda' : 'Łąka'),
  material: (_hx, hy) => (hy === 0 ? 'water 2x2' : 'meadow green'),
  ownerColour: () => 'żółty',
  unitName: () => null,
};

function hex(state: Hex['state'], take: Hex['take'], id: number | null, road = false): Hex {
  return { state, road, take, taker: id === null ? null : { kind: 'entity', id } };
}

describe('the hex line', () => {
  it('says what stands on the hex with its owner, else its ground, then what it allows', async () => {
    const words = await loadEditorMessages('pol');
    const line = (
      of: Hex,
      at = AT,
      tint: CellTint = { entry: 0, colour: 0x808080 },
      rough: RoughnessException | null = null,
    ) => {
      const { what, state } = hexLineText(of, at, NAMES, words, tint, rough);
      return `${what}${state}`;
    };
    expect(line(hex('build', null, null))).toBe(' · Łąka · chodzenie i budowa');
    expect(line(hex('blocked', 'blocks', BARRACKS))).toBe(' · Koszary, gracz 1 (żółty) · nie do przejścia');
    expect(line(hex('walk', 'keeps', BARRACKS))).toBe(' · przy: Koszary, gracz 1 (żółty) · tylko chodzenie');
    expect(line(hex('walk', 'keeps', TREE))).toBe(' · przy: Drzewo · tylko chodzenie');
    expect(line(hex('build', 'holds', SWORDSMAN))).toBe(' · Miecznik, gracz 1 (żółty) · chodzenie i budowa');
    expect(line(hex('build', null, null, true))).toBe(' · Droga, Łąka · chodzenie i budowa');
    expect(line(hex('water', null, null), { col: 3, row: 0 })).toBe(' · Głęboka woda · woda, tylko statki');
    // A tint by number until the table is read, then as the palette names it.
    expect(line(hex('build', null, null), AT, { entry: 37, colour: null })).toBe(
      ' · Łąka, barwa 37 · chodzenie i budowa',
    );
    expect(line(hex('build', null, null), AT, { entry: 37, colour: 0x404040 })).toBe(
      ' · Łąka, ciemniejsza (barwa 37) · chodzenie i budowa',
    );
    // A pace the map sets apart from the ground's, after what the hex allows.
    expect(line(hex('walk', null, null), AT, { entry: 0, colour: null }, 'slower')).toBe(
      ' · Łąka · tylko chodzenie · wolniejszy krok niż na tym podłożu (z mapy)',
    );
  });
});
