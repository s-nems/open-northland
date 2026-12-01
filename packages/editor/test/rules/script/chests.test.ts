import { MAX_LONG_LIST_ENTRIES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { addChestOpenedRule, CHEST_WATCH_RANGE, chestWatchers } from '../../../src/rules/script/chests.js';
import { scriptIndex } from '../../../src/rules/script/used-by.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const CHEST = { hx: 50, hy: 60 } as const;
const END = { folder: 'f2', at: 2 } as const;
const NAMES = { area: 'Skrzynia 1', rule: 'Skrzynia 1 otwarta' } as const;

describe('a rule for when a chest is opened', () => {
  it('waits for no unopened chest in a new area round the chest, as the original maps write it', () => {
    const script = rulesScript();
    const edit = addChestOpenedRule(script, END, CHEST, NAMES);
    expect(edit).toMatchObject({ rule: 'r6', refused: null, base: script });
    expect(edit.step.key).toBe('rules.steps.chestRule');
    expect(edit.script.places.at(-1)).toEqual({
      id: 'a3',
      kind: 'area',
      ...CHEST,
      range: CHEST_WATCH_RANGE,
      label: NAMES.area,
    });
    expect(edit.script.folders[1]?.rules.at(-1)).toEqual({
      id: 'r6',
      label: NAMES.rule,
      active: true,
      visible: false,
      require: 'none',
      conditions: [{ kind: 'chestInArea', area: 'a3' }],
      actions: [],
    });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('lists the rules that watch the chest, and none for a chest elsewhere', () => {
    const script = addChestOpenedRule(rulesScript(), END, CHEST, NAMES).script;
    const index = scriptIndex({ script });
    expect(chestWatchers(script, index, { hx: CHEST.hx + CHEST_WATCH_RANGE, hy: CHEST.hy })).toEqual(['r6']);
    expect(chestWatchers(script, index, { hx: CHEST.hx + CHEST_WATCH_RANGE + 1, hy: CHEST.hy })).toEqual([]);
    // Area a1 holds the node, but no rule asks it about a chest.
    expect(chestWatchers(script, index, { hx: 20, hy: 22 })).toEqual([]);
  });

  it('changes nothing once the places are full', () => {
    const script = rulesScript();
    const full = {
      ...script,
      places: Array.from({ length: MAX_LONG_LIST_ENTRIES }, (_, at) => ({
        id: `p${at + 1}` as const,
        kind: 'point' as const,
        hx: 0,
        hy: 0,
      })),
    };
    const edit = addChestOpenedRule(full, END, CHEST, NAMES);
    expect(edit).toMatchObject({ rule: null, refused: 'listFull' });
    expect(edit.script).toBe(full);
  });
});
