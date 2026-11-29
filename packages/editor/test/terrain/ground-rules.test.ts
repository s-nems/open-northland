import { describe, expect, it } from 'vitest';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';

describe('ground rules', () => {
  const rules = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);

  it('list the materials by priority and name the tool that paints each', () => {
    expect(rules.materials).toEqual([
      { name: 'meadow green', tool: 'ground' },
      // One pattern of a listed kind: painted whole.
      { name: 'mountain all', tool: 'ground' },
      { name: 'water shallow', tool: 'water' },
      { name: 'plaster 1x1', tool: 'ground' },
      { name: 'mud 2x2', tool: 'ground' },
      // One pattern of no listed kind, the ground the game lays under a house: painted by no tool.
      { name: 'house all', tool: null },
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
      0, 2, 6, 6,
    ]);
  });

  it('give a triangle the pattern of its material at its cell', () => {
    expect([
      rules.patternAt(0, 6, 8), // column 1 and row 1 of the period of 5 by 7
      rules.patternAt(1, 6, 8),
      rules.patternAt(6, 6, 8),
    ]).toEqual(['block meadow 00 02 01', 'mountain 01', 'border']);
    expect(() => rules.patternAt(7, 0, 0)).toThrow(RangeError);
  });
});
