import {
  MAX_LABEL_CHARS,
  type ResultLine,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  duplicateFolder,
  duplicateLine,
  duplicateRules,
  type RuleCopy,
} from '../../../src/rules/script/duplicate.js';
import { ownGroups } from '../../../src/rules/script/people.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const copyOf = (copies: readonly RuleCopy[]): RuleId => {
  const [made] = copies;
  if (made === undefined) throw new Error('no copy');
  return made.copy;
};
const order = (script: ReturnType<typeof rulesScript>) =>
  script.folders.map((folder) => [folder.id, folder.rules.map((rule) => rule.id)]);

describe('duplicating rules', () => {
  it('copies a folder after it, the references inside the copied set pointing to the copies', () => {
    const edit = duplicateFolder(rulesScript(), 'f1');
    expect(edit.folder).toBe('f3');
    expect(order(edit.script)).toEqual([
      ['f1', ['r1', 'r2', 'r3']],
      ['f3', ['r6', 'r7', 'r8']],
      ['f2', ['r4', 'r5']],
    ]);
    expect(edit.script.folders[1]?.label).toBe('Start');
    // r1 switches r2 on, r2 switches r3 on and r3 switches r2 off: the copies do so among themselves.
    expect(ruleOf(edit.script, 'r6').actions.at(-1)).toEqual({ op: 'ActivateMission', rule: 'r7' });
    expect(ruleOf(edit.script, 'r7').actions.at(-1)).toEqual({ op: 'ActivateMission', rule: 'r8' });
    expect(ruleOf(edit.script, 'r8').actions.at(-1)).toEqual({ op: 'DeactivateMission', rule: 'r7' });
    expect(edit.step.key).toBe('rules.steps.duplicateFolder');
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('keeps every other reference of a copy, its settings and its goal text', () => {
    const base = rulesScript();
    const edit = duplicateFolder(base, 'f2');
    const { id: _, ...copy } = ruleOf(edit.script, 'r6');
    const { id: __, ...original } = ruleOf(base, 'r4');
    // r4 waits for r3, outside the copied folder.
    expect(copy).toEqual(original);
    // r5 switches itself on mid-way, so its copy switches the copy on.
    expect(ruleOf(edit.script, 'r7').actions[1]).toEqual({ op: 'ActivateMission', rule: 'r7' });
    expect(ruleOf(edit.script, 'r5')).toBe(ruleOf(base, 'r5'));
  });

  it('copies a rule right after it, rewiring only its references to itself', () => {
    const edit = duplicateRules(rulesScript(), ['r2']);
    expect(edit.copies).toEqual([{ source: 'r2', copy: 'r6' }]);
    expect(order(edit.script)[0]).toEqual(['f1', ['r1', 'r2', 'r6', 'r3']]);
    expect(ruleOf(edit.script, 'r6')).toEqual({ ...ruleOf(rulesScript(), 'r2'), id: 'r6' });
    const repeating = duplicateRules(rulesScript(), ['r5']);
    expect(ruleOf(repeating.script, 'r6').actions[1]).toEqual({ op: 'ActivateMission', rule: 'r6' });
    expect(repeating.step.key).toBe('rules.steps.duplicateRule');
    expect(canonicalScript(repeating.script)).toStrictEqual(repeating.script);
  });

  it('copies a selection after its last rule in each folder, one step, the copies running among themselves', () => {
    // Picked out of run order: the copies still follow it.
    const edit = duplicateRules(rulesScript(), ['r4', 'r3', 'r1']);
    expect(edit.copies).toEqual([
      { source: 'r1', copy: 'r6' },
      { source: 'r3', copy: 'r7' },
      { source: 'r4', copy: 'r8' },
    ]);
    expect(order(edit.script)).toEqual([
      ['f1', ['r1', 'r2', 'r3', 'r6', 'r7']],
      ['f2', ['r4', 'r8', 'r5']],
    ]);
    // r4 waits for r3, which was copied too: r4's copy waits for r3's copy.
    expect(ruleOf(edit.script, 'r8').conditions).toEqual([{ op: 'IsMissionDone', rule: 'r7' }]);
    // r1 switches r2 on, which was not copied.
    expect(ruleOf(edit.script, 'r6').actions.at(-1)).toEqual({ op: 'ActivateMission', rule: 'r2' });
    expect(edit.step).toEqual({ key: 'rules.steps.duplicateRules', params: { count: 3 } });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('names a named rule’s copy beside the names taken, keeping the name a rule cannot carry', () => {
    const named = duplicateRules(rulesScript(), ['r1', 'r2'], (label, taken) =>
      taken.has(`${label}+`) ? `${label}++` : `${label}+`,
    );
    expect(ruleOf(named.script, 'r6').label).toBe('Odprawa+');
    // r2 has no name, and its copy none either.
    expect(ruleOf(named.script, 'r7').label).toBeUndefined();
    const again = duplicateRules(named.script, ['r1'], (label, taken) =>
      taken.has(`${label}+`) ? `${label}++` : `${label}+`,
    );
    expect(ruleOf(again.script, copyOf(again.copies)).label).toBe('Odprawa++');
    const tooLong = duplicateRules(rulesScript(), ['r1'], () => 'x'.repeat(MAX_LABEL_CHARS + 1));
    expect(ruleOf(tooLong.script, 'r6').label).toBe('Odprawa');
  });

  it('refuses a copy once the rule or folder ids ran out', () => {
    const script = rulesScript();
    const [start, end] = script.folders;
    if (start === undefined || end === undefined) throw new Error('no folders');
    const last = {
      ...script,
      folders: [start, { ...end, rules: [...end.rules, { ...end.rules[0], id: 'r999999999' }] }],
    } as typeof script;
    const rule = duplicateRules(last, ['r1']);
    expect(rule).toMatchObject({ copies: [], refused: 'noFreeId' });
    expect(rule.script).toBe(last);
    expect(duplicateFolder(last, 'f1')).toMatchObject({ folder: null, refused: 'noFreeId' });
  });
});

/** The fixture with rule `r4` running `actions`, and group `g9` of people nobody else reaches. */
function withActions(actions: readonly ResultLine[]): ScriptDocument {
  const script = rulesScript();
  const grouped = { ...script, groups: [...script.groups, { id: 'g9', kind: 'people', number: 9 }] };
  return withRule(grouped as ScriptDocument, 'r4', (rule) => ({ ...rule, actions: [...actions] }));
}
const won: ResultLine = { op: 'MissionWon', player: 0 };
const squad = (people: string): ResultLine =>
  ({
    op: 'SetHumanX',
    player: 0,
    tribe: 'viking',
    job: 'soldier_sword_short',
    point: 'p1',
    people,
    behaviour: 0,
    amount: 10,
  }) as ResultLine;
const equip = (people: string, good: string): ResultLine =>
  ({ op: 'EquipHumans', people, good }) as ResultLine;
const stance = (player: number, otherPlayer: number): ResultLine => ({
  op: 'SetDiplomacy',
  player,
  otherPlayer,
  stance: 'friend',
});

describe('duplicating a line', () => {
  it('copies a condition right below it, a raw one as it is, as one step', () => {
    const edit = duplicateLine(rulesScript(), 'r5', 'conditions', 1, 'unused');
    const conditions = ruleOf(edit.script, 'r5').conditions;
    expect(conditions).toEqual([
      { op: 'TimeGone', seconds: 600 },
      { op: 'raw', tokens: ['NumberOfHumansNearPos', '1', '2'] },
      { op: 'raw', tokens: ['NumberOfHumansNearPos', '1', '2'] },
    ]);
    expect(edit).toMatchObject({ at: 2, group: null, refused: null });
    expect(edit.step.key).toBe('rules.steps.duplicateCondition');
    // In a rule that does not repeat, a time is a condition like any other.
    expect(
      ruleOf(duplicateLine(rulesScript(), 'r5', 'conditions', 0, '').script, 'r5').conditions[1],
    ).toEqual({ op: 'TimeGone', seconds: 600 });
  });

  it('refuses a second time in a repeating rule, which would change what paces it', () => {
    const script = rulesScript();
    const edit = duplicateLine(script, 'r3', 'conditions', 1, '');
    expect(edit).toMatchObject({ refused: 'oneInterval', script });
    expect(duplicateLine(script, 'r3', 'conditions', 0, '').refused).toBeNull();
  });

  it('copies an action row whole, a shortcut with both its lines', () => {
    const script = withActions([won, stance(0, 2), stance(2, 0), won]);
    const edit = duplicateLine(script, 'r4', 'actions', 1, '');
    const { actions } = ruleOf(edit.script, 'r4');
    expect(actions).toEqual([won, stance(0, 2), stance(2, 0), stance(0, 2), stance(2, 0), won]);
    expect(edit.at).toBe(3);
    expect(edit.step.key).toBe('rules.steps.duplicateAction');
    expect(actionRows(actions, ownGroups(edit.script)).map(({ index, count }) => [index, count])).toEqual([
      [0, 1],
      [1, 2],
      [3, 2],
      [5, 1],
    ]);
  });

  it('gives a copy of people with equipment a group of its own, its goods going along', () => {
    const script = withActions([squad('g9'), equip('g9', 'mail'), equip('g9', 'mead'), won]);
    const edit = duplicateLine(script, 'r4', 'actions', 0, 'Grupa 1');
    const made = edit.script.groups.find((group) => group.label === 'Grupa 1');
    expect(made).toMatchObject({ kind: 'people' });
    if (made === undefined) throw new Error('no group');
    expect(edit).toMatchObject({ at: 3, group: made.id, refused: null });
    const { actions } = ruleOf(edit.script, 'r4');
    expect(actions.slice(3)).toEqual([squad(made.id), equip(made.id, 'mail'), equip(made.id, 'mead'), won]);
    // Both lines keep their equipment folded into them.
    expect(actionRows(actions, ownGroups(edit.script)).map(({ index, count }) => [index, count])).toEqual([
      [0, 3],
      [3, 3],
      [6, 1],
    ]);
    // People of no equipment keep their group.
    const plain = duplicateLine(withActions([squad('g9')]), 'r4', 'actions', 0, 'unused');
    expect(ruleOf(plain.script, 'r4').actions).toEqual([squad('g9'), squad('g9')]);
    expect(plain.script.groups).toHaveLength(script.groups.length);
  });
});
