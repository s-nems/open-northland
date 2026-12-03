import type { GroundView } from '@open-northland/map-format';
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

  it('repeat the blocks of a material whole where every one of its patterns is seamless', () => {
    const seamlessBlocks = (view: GroundView, material: string): GroundView => ({
      ...view,
      patterns: view.patterns.map((pattern) =>
        pattern.editGroups.includes(material) && pattern.editName?.startsWith('block ') === true
          ? { ...pattern, seamless: true }
          : pattern,
      ),
    });
    const marked = groundRules(
      seamlessBlocks(seamlessBlocks(GROUND_VIEW, 'mud 2x2'), 'meadow green'),
      GROUND_TRANSITIONS,
    );
    const mud = marked.rankOf('mud 2x2');
    // Mud's 2 x 2 blocks repeat over 6 by 8 cells instead of the 11 by 15 of the shipped maps.
    expect([marked.patternAt(mud, 11, 15), rules.patternAt(mud, 11, 15)]).toEqual([
      'block mud 11 04 03',
      'block mud 00 00 00',
    ]);
    // The single `meadow 01` is not seamless, so the meadow keeps its period of 5 by 7.
    expect(marked.patternAt(0, 6, 8)).toBe(rules.patternAt(0, 6, 8));
  });
});
