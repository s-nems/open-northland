import { groundRules, TILING_BLOCKS } from '@open-northland/editor/terrain';
import { describe, expect, it } from 'vitest';
import { conversionViewUnderTest, hasRealIr, transitionRecordsUnderTest } from '../helpers.js';

describe.runIf(hasRealIr())('ground rules of the content', () => {
  it('give „Podłoże” 21 land materials and void, „Woda” two waters, and no tool the six others', () => {
    const { materials } = groundRules(conversionViewUnderTest(), transitionRecordsUnderTest());
    const paintedBy = (tool: string | null) =>
      materials.filter((material) => material.tool === tool).map(({ name }) => name);
    expect(paintedBy('ground')).toHaveLength(22);
    expect(materials.at(-1)).toEqual({ name: 'misc', tool: 'ground' });
    expect(paintedBy('water').sort()).toEqual(['water 2x2', 'water shallow']);
    // MAP-FORMAT.md "Terrain document": valid in a map and kept, written by no tool.
    expect(paintedBy(null).sort()).toEqual([
      'house all',
      'mountain all',
      'road all',
      'sand',
      'water all',
      'water bright',
    ]);
  });

  it('name a material of the content in every row of the tiling table', () => {
    const names = groundRules(conversionViewUnderTest(), transitionRecordsUnderTest()).materials.map(
      ({ name }) => name,
    );
    expect(Object.keys(TILING_BLOCKS).filter((name) => !names.includes(name))).toEqual([]);
  });
});
