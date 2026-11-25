import type { Rule, ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { Referent } from '../../../src/rules/script/references.js';
import { type ScriptIndex, scriptIndex } from '../../../src/rules/script/used-by.js';
import { largeScript, rulesScript } from '../../fixtures/rules.js';

/** A scope whose script a test replaces, as the map model's scopes do. */
function scope(script: ScriptDocument): { script: ScriptDocument } {
  return { script };
}

/** Everything `index` answers about the referents and rules `script` declares. */
function answers(index: ScriptIndex, script: ScriptDocument) {
  const rules = script.folders.flatMap((folder) => folder.rules);
  const referents: Referent[] = [
    ...rules.map((rule) => rule.id),
    ...script.places.map((place) => place.id),
    ...script.groups.map((group) => group.id),
    ...script.tributes.map((tribute) => tribute.id),
    ...script.signals.map((signal) => signal.id),
    ...script.seats.map((row) => row.seat),
    't1',
    'pg1',
  ];
  return {
    uses: referents.map((referent) => [referent, index.usesOf(referent)]),
    rules: rules.map((rule) => [index.rule(rule.id), index.situation(rule.id), index.namedBy(rule.id)]),
  };
}

function replaceRule(script: ScriptDocument, id: string, change: (rule: Rule) => Rule): ScriptDocument {
  return {
    ...script,
    folders: script.folders.map((folder) =>
      folder.rules.some((rule) => rule.id === id)
        ? { ...folder, rules: folder.rules.map((rule) => (rule.id === id ? change(rule) : rule)) }
        : folder,
    ),
  };
}

describe('script index', () => {
  it('lists the lines, goal texts and computer fields that name a thing, in run order', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.usesOf('g1')).toEqual([
      { where: 'line', rule: 'r2', list: 'conditions', index: 0, op: 'FindPosByHumans', field: 'people' },
      { where: 'line', rule: 'r3', list: 'actions', index: 0, op: 'SendHuman', field: 'people' },
      { where: 'computer', seat: 1, path: ['tasks', 1, 'group'] },
    ]);
    expect(index.usesOf('t1')).toEqual([
      { where: 'line', rule: 'r2', list: 'actions', index: 0, op: 'CreateTribute', field: 'text' },
      { where: 'goalText', rule: 'r4' },
    ]);
    expect(index.usesOf('a2')).toEqual([
      { where: 'computer', seat: 1, path: ['defaultPosition'] },
      { where: 'computer', seat: 1, path: ['tasks', 0, 'area'] },
    ]);
    expect(index.usesOf(0).map((use) => use.where === 'line' && use.op)).toEqual([
      'ExploreArea',
      'CreateTribute',
      'MissionWon',
    ]);
  });

  it('counts no named form, unfilled field or raw line as a use', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.usesOf('untagged')).toEqual([]);
    expect(index.usesOf('wholeMap')).toEqual([]);
    expect(index.usesOf('NumberOfHumansNearPos')).toEqual([]);
    expect(index.usesOf('sq1')).toEqual([
      { where: 'line', rule: 'r5', list: 'actions', index: 0, op: 'SetWeather', field: 'square' },
    ]);
  });

  it('lists what a rule names, each once, its goal text last', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.namedBy('r2')).toEqual(['g1', 'a1', 'tr1', 0, 1, 't1', 'sg1', 'r3']);
    expect(index.namedBy('r4')).toEqual(['r3', 0, 't1']);
    expect(index.namedBy('r9')).toEqual([]);
  });

  it('says a rule is switched on by others only through another rule switching it on', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.situation('r2').switchedOnByOthers).toBe(true);
    // r5 switches itself on, and r2 is also switched off by r3: neither counts.
    expect(index.situation('r5').switchedOnByOthers).toBe(false);
    expect(index.situation('r1').switchedOnByOthers).toBe(false);
  });

  it('numbers the rules in run order from 0 across folders', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.rule('r4')?.run).toBe(3);
    expect(index.rule('r9')).toBeUndefined();
  });

  it('answers after replaced, moved and removed rules as an index of the new script does', () => {
    const shown = scope(rulesScript());
    const index = scriptIndex(shown);
    answers(index, shown.script);
    shown.script = replaceRule(shown.script, 'r2', (rule) => ({
      ...rule,
      conditions: [{ op: 'FindPosByHumans', people: 'g1', area: 'a2' }],
    }));
    const [start, end] = shown.script.folders;
    if (start === undefined || end === undefined) throw new Error('the fixture has two folders');
    shown.script = {
      ...shown.script,
      folders: [
        { ...start, rules: [...end.rules.slice(0, 1), ...start.rules] },
        { ...end, rules: [] },
      ],
      computer: [],
    };
    expect(answers(index, shown.script)).toEqual(answers(scriptIndex(scope(shown.script)), shown.script));
    expect(index.rule('r4')?.run).toBe(0);
    expect(index.usesOf('a1')).toEqual([]);
    expect(index.usesOf('r5')).toEqual([]);
  });

  it('answers at the size of the largest content script after edits as one built anew', () => {
    const shown = scope(largeScript());
    const index = scriptIndex(shown);
    answers(index, shown.script);
    shown.script = replaceRule(shown.script, 'r100', (rule) => ({
      ...rule,
      actions: rule.actions.slice(1),
    }));
    shown.script = replaceRule(shown.script, 'r300', (rule) => ({ ...rule, conditions: [] }));
    const [folder] = shown.script.folders;
    if (folder === undefined) throw new Error('the large script has one folder');
    const rules = folder.rules.filter((rule) => rule.id !== 'r7');
    shown.script = {
      ...shown.script,
      folders: [{ ...folder, rules: [...rules.slice(1), ...rules.slice(0, 1)] }],
    };
    expect(answers(index, shown.script)).toEqual(answers(scriptIndex(scope(shown.script)), shown.script));
  });
});
