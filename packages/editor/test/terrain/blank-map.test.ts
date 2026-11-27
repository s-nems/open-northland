import { describe, expect, it } from 'vitest';
import { blankMap } from '../../src/terrain/blank-map.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STAMP = { release: '0.9.0', at: '2026-11-01T10:00:00Z' };
/** The rank of the fixture's `mud 2x2`. */
const MUD = 4;

describe('blank map', () => {
  const maker = {
    stamp: {
      id: '0b5b1c84-2d3e-4f5a-8b9c-0d1e2f3a4b5c',
      made: STAMP,
      pack: 'c0ffee'.padEnd(64, '0'),
      title: { pol: 'Nowa' },
    },
    language: 'pol',
    kind: 'scenario',
  } as const;

  it('holds one ground baked by the rules, nothing on it, and reads as a map', () => {
    const map = blankMap({ width: 60, height: 61 }, 'mud 2x2', RULES, maker);
    const { terrain } = map.main;
    expect([terrain.width, terrain.height, terrain.materials.names]).toEqual([60, 61, ['mud 2x2']]);
    const patternOf = (cell: number) => terrain.ground.patterns[terrain.ground.a[cell] ?? 0];
    expect(patternOf(60 + 2)).toBe(RULES.patternAt(MUD, 2, 1));
    expect([...terrain.transitions.a1, ...terrain.transitions.b2].every((value) => value === 0)).toBe(true);
    expect(map.main.script.units).toEqual([]);
  });

  it('writes the defaults of its kind: a skirmish its lobby table, the last one standing, both lists', () => {
    const skirmish = blankMap({ width: 60, height: 60 }, 'mud 2x2', RULES, { ...maker, kind: 'skirmish' });
    expect(skirmish.meta).toMatchObject({
      kind: 'skirmish',
      ending: { choice: 'eliminate' },
      listing: { types: ['userMultiplayer', 'userSinglePlayer'] },
    });
    expect(skirmish.main.script.lobby).toEqual({ offers: [], hidden: [], fixedColours: false, unparsed: [] });
    const scenario = blankMap({ width: 60, height: 60 }, 'mud 2x2', RULES, maker);
    expect(scenario.meta).toMatchObject({
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      listing: { types: ['userSinglePlayer'] },
    });
    expect('lobby' in scenario.main.script).toBe(false);
    expect(scenario.main.script.folders).toEqual([{ id: 'f1', rules: [] }]);
  });

  it('refuses a side outside the editor’s and a ground no tool paints', () => {
    expect(() => blankMap({ width: 1001, height: 60 }, 'mud 2x2', RULES, maker)).toThrow(RangeError);
    expect(() => blankMap({ width: 60, height: 60 }, 'mountain all', RULES, maker)).toThrow(RangeError);
  });
});
