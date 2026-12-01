import { describe, expect, it } from 'vitest';
import { openMapModel } from '../../src/model/index.js';
import { blankMap, plannedMap } from '../../src/terrain/blank-map.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { transitionBake } from '../../src/terrain/transition-bake.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STAMP = { release: '0.9.0', at: '2026-11-01T10:00:00Z' };
/** The ranks of the fixture's `mud 2x2` and `meadow green`. */
const MUD = 4;
const MEADOW = 0;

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
    expect(skirmish.meta.listing).toEqual({ types: ['userMultiplayer', 'userSinglePlayer'] });
    expect(skirmish.editor).toMatchObject({
      kind: 'skirmish',
      ending: { choice: 'eliminate' },
      intended: [],
    });
    expect(skirmish.main.script.lobby).toEqual({ offers: [] });
    const scenario = blankMap({ width: 60, height: 60 }, 'mud 2x2', RULES, maker);
    expect(scenario.meta.listing).toEqual({ types: ['userSinglePlayer'] });
    expect(scenario.editor).toMatchObject({ kind: 'scenario', ending: { choice: 'ownRules' } });
    expect('lobby' in scenario.main.script).toBe(false);
    expect(scenario.main.script.folders).toEqual([{ id: 'f1', rules: [] }]);
  });

  it('refuses a side outside the editor’s and a ground no tool paints', () => {
    expect(() => blankMap({ width: 1001, height: 60 }, 'mud 2x2', RULES, maker)).toThrow(RangeError);
    expect(() => blankMap({ width: 60, height: 60 }, 'house all', RULES, maker)).toThrow(RangeError);
  });

  it('lays a plan cell by cell, with the overlays a brush leaves where its grounds meet', () => {
    const size = { width: 60, height: 60 };
    const cells = new Uint8Array(size.width * size.height);
    // A square of meadow in mud, and one cell of meadow alone.
    for (let row = 20; row < 30; row++) cells.fill(1, row * size.width + 20, row * size.width + 30);
    cells[45 * size.width + 45] = 1;
    const plan = { size, names: ['mud 2x2', 'meadow green'], cells };
    const map = plannedMap(plan, RULES, maker);
    const { terrain } = map.main;
    expect(terrain.materials.names).toEqual(plan.names);
    expect(terrain.materials.cells[45 * size.width + 45]).toBe(1);
    // Each triangle shows the lowest-priority material of its corners, as the ground of a fill does.
    const baked = bakedGround(
      RULES,
      size.width,
      size.height,
      [...cells].map((index) => (index === 0 ? MUD : MEADOW)),
    );
    const patternsOf = (lane: ArrayLike<number>, names: readonly string[]) =>
      Array.from(lane, (index) => names[index]);
    expect(patternsOf(terrain.ground.a, terrain.ground.patterns)).toEqual(
      patternsOf(baked.a, baked.patterns),
    );
    expect(patternsOf(terrain.ground.b, terrain.ground.patterns)).toEqual(
      patternsOf(baked.b, baked.patterns),
    );
    expect(terrain.transitions.records.length).toBeGreaterThan(0);
    // The rule over the whole opened map changes nothing: the documents already hold its overlays.
    const model = openMapModel(map);
    const edit = model.editTerrain(null);
    transitionBake(model.main.terrain, edit, RULES.transitions).reset({
      minCol: 0,
      maxCol: size.width - 1,
      minRow: 0,
      maxRow: size.height - 1,
    });
    expect(edit.finish({ name: { key: 'check', params: {} }, stage: 'terrain' })).toBeNull();
  });

  it('refuses a plan of a ground no tool paints, a cell past its grounds or cells short of its size', () => {
    const size = { width: 60, height: 60 };
    const cells = new Uint8Array(size.width * size.height);
    expect(() => plannedMap({ size, names: ['house all'], cells }, RULES, maker)).toThrow(RangeError);
    expect(() => plannedMap({ size, names: [], cells }, RULES, maker)).toThrow(RangeError);
    expect(() => plannedMap({ size, names: ['mud 2x2'], cells: cells.subarray(1) }, RULES, maker)).toThrow(
      RangeError,
    );
    const past = cells.slice();
    past[7] = 1;
    expect(() => plannedMap({ size, names: ['mud 2x2'], cells: past }, RULES, maker)).toThrow(RangeError);
  });
});
