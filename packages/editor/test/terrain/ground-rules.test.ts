import { describe, expect, it } from 'vitest';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';

describe('ground rules', () => {
  const rules = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);

  it('list the materials by priority and name the tool that paints each', () => {
    expect(rules.materials).toEqual([
      { name: 'meadow green', tool: 'ground' },
      // One pattern and no blocks: valid in a map, painted by no tool.
      { name: 'mountain all', tool: null },
      { name: 'water shallow', tool: 'water' },
      { name: 'plaster 1x1', tool: 'ground' },
      { name: 'mud 2x2', tool: 'ground' },
      { name: 'misc', tool: 'ground' },
    ]);
  });

  it('tell water from every other material, a name the content lacks among them', () => {
    expect(['water shallow', 'meadow green', 'misc', 'moss'].map((name) => rules.isWater(name))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('rank a material by its place, and a name the content lacks as void', () => {
    expect(['meadow green', 'water shallow', 'misc', 'moss'].map((name) => rules.rankOf(name))).toEqual([
      0, 2, 5, 5,
    ]);
  });

  it('give a triangle the pattern of its material at its cell', () => {
    expect([
      rules.patternAt(0, 6, 8), // column 1 and row 1 of the period of 5 by 7
      rules.patternAt(1, 6, 8),
      rules.patternAt(5, 6, 8),
    ]).toEqual(['block meadow 00 02 01', 'mountain 01', 'border']);
    expect(() => rules.patternAt(6, 0, 0)).toThrow(RangeError);
  });
});
