import type { EquipCategory } from '@open-northland/data';
import type { ActionLine, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { commitScriptEdit } from '../../../src/rules/script/edit.js';
import { deleteLine, moveAction, setLine } from '../../../src/rules/script/lines.js';
import {
  equipmentOf,
  equipmentOffer,
  equipmentShared,
  equipPeople,
  equippedWith,
  outfitOf,
  ownEquipmentGroup,
  ownGroups,
  placedGoods,
} from '../../../src/rules/script/people.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { actionRowSentence } from '../../../src/rules/sentences/rule.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { PEOPLE } from '../../fixtures/people.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { testContext } from '../../support/rule-vocabulary.js';

const one = {
  kind: 'spawnPeople',
  seat: 0,
  figure: { profession: 'soldier', weapon: 'sword_short' },
  point: 'p1',
  into: 'none',
  behavior: [],
  count: 1,
} as const satisfies ActionLine;
const ten = (into: string): ActionLine => ({ ...one, into, count: 10 }) as ActionLine;
const equip = (people: string, good: string): ActionLine =>
  ({ kind: 'equipPeople', people, good }) as ActionLine;
const won: ActionLine = { kind: 'winMatch', seat: 0 };
const named: ActionLine = { kind: 'namePerson', people: 'gp9', text: 't1' };

/** The slots of the test's goods: mail and boots, two carried goods and a weapon. */
const SLOTS: Readonly<Record<string, EquipCategory>> = {
  mail: 'armor',
  chain: 'armor',
  boots: 'boots',
  mead: 'misc',
  amulet: 'misc',
  sword: 'weapon',
};
const slotOf = (good: string) => SLOTS[good];

/** The fixture with group `gp9` of people nobody else reaches, and rule `r4` running `actions`. Group
 *  `gp200` of the fixture holds person u1, and seat 1's computer spawns into it. */
function withActions(actions: readonly ActionLine[]): ScriptDocument {
  const script = rulesScript();
  const grouped = { ...script, groups: [...script.groups, { id: 'gp9', kind: 'people' }] };
  return withRule(grouped as ScriptDocument, 'r4', (rule) => ({ ...rule, actions: [...actions] }));
}
const actionsOf = (script: ScriptDocument) => ruleOf(script, 'r4').actions;
/** The rows of rule `r4` of `script`, each as its first line and its line count. */
const rows = (script: ScriptDocument) =>
  actionRows(actionsOf(script), ownGroups(script)).map(({ index, count }) => [index, count]);
const slotOfLine = (line: ActionLine) => ({ list: 'actions', line }) as const;
/** Every seat of the fixture plays the vikings. */
const seatTribe = { seatTribe: () => 'viking', people: PEOPLE };

describe('the equipment of a line that gives people', () => {
  it('folds the equip lines right after the one line that gives its own group people, as a map opens', () => {
    const script = withActions([
      ten('gp9'),
      equip('gp9', 'mail'),
      equip('gp9', 'mead'),
      equip('gp200', 'mead'),
      won,
    ]);
    expect(rows(script)).toEqual([
      [0, 3],
      [3, 1],
      [4, 1],
    ]);
    expect(equipmentOf(actionsOf(script), 0, ownGroups(script))).toEqual(['mail', 'mead']);
  });

  it('leaves the equip lines of a shared group lines of their own', () => {
    // Person u1 stands in gp200, and seat 1's computer spawns into it.
    expect(rows(withActions([ten('gp200'), equip('gp200', 'mail')]))).toEqual([
      [0, 1],
      [1, 1],
    ]);
    const spawnedOnly = { ...rulesScript(), units: [] };
    expect(ownGroups(withRule(spawnedOnly, 'r4', (rule) => ({ ...rule, actions: [ten('gp200')] })))).toEqual(
      new Set(),
    );
    // Another line gives the group people, or another equip line equips it.
    const twice = withActions([ten('gp9'), ten('gp9'), equip('gp9', 'mead')]);
    expect(rows(twice)).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    const elsewhere = withRule(withActions([ten('gp9'), equip('gp9', 'mead')]), 'r1', (rule) => ({
      ...rule,
      actions: [...rule.actions, equip('gp9', 'amulet')],
    }));
    expect(rows(elsewhere).map(([, count]) => count)).toEqual([1, 1]);
    // An equip line a line stands between, as an original map's script holds them, stays a line too.
    expect(rows(withActions([{ ...one, into: 'gp9' }, named, equip('gp9', 'mead')]))).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    // So does one that reaches a share of the group, and the group's other equip lines with it.
    const share = { kind: 'equipPeople', people: 'gp9', good: 'mead', sharePct: 10 } as const;
    expect(rows(withActions([ten('gp9'), equip('gp9', 'mail'), share]))).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
  });

  it("deletes and moves a line of a shared group alone, leaving the other people's goods", () => {
    const script = withActions([{ ...one, into: 'gp9' }, ten('gp9'), equip('gp9', 'mead')]);
    expect(actionsOf(deleteLine(script, 'r4', 'actions', 1).script)).toEqual([
      { ...one, into: 'gp9' },
      equip('gp9', 'mead'),
    ]);
    expect(actionsOf(moveAction(script, 'r4', 1, 0).script)).toEqual([
      ten('gp9'),
      { ...one, into: 'gp9' },
      equip('gp9', 'mead'),
    ]);
  });

  it('moves a line down or up past equip lines that stand apart from the line of their group', () => {
    const apart = withActions([
      { ...one, into: 'gp9' },
      won,
      equip('gp9', 'mead'),
      equip('gp9', 'amulet'),
      named,
    ]);
    // „↓” on the second line puts it after the next row, counted without it; „↑” before the one above.
    expect(actionsOf(moveAction(apart, 'r4', 1, 2).script).map((line) => line.kind)).toEqual([
      'spawnPeople',
      'equipPeople',
      'winMatch',
      'equipPeople',
      'namePerson',
    ]);
    expect(actionsOf(moveAction(apart, 'r4', 1, 0).script)[0]).toEqual(won);
  });

  it('reads its goods after the line, a good given more than once once with its count', () => {
    const context = testContext();
    const script = withActions([
      ten('gp9'),
      equip('gp9', 'mail'),
      equip('gp9', 'mead'),
      equip('gp9', 'mead'),
    ]);
    const actions = actionsOf(script);
    const [row] = actionRows(actions, ownGroups(script));
    if (row === undefined) throw new Error('no row');
    expect(sentenceText(actionRowSentence(actions, row, context))).toContain(
      ' equipment=good:mail, 2xgood:mead',
    );
    const [bare] = actionRows([ten('gp9')], ownGroups(script));
    if (bare === undefined) throw new Error('no row');
    expect(sentenceText(actionRowSentence([ten('gp9')], bare, context))).not.toContain('equipment');
  });

  it('writes the equip lines in one step, a line of no group joining a new group first', () => {
    const { model } = openWithScript(withActions([won, one]));
    const history = createHistory();
    const before = model.main.script;
    const edit = equipPeople(before, 'r4', 1, ['mail', 'mead', 'mead'], 'Posiłki 1');
    expect(edit.refused).toBeNull();
    commitScriptEdit(model, history, edit);
    const group = edit.script.groups.find((each) => each.label === 'Posiłki 1');
    if (group === undefined) throw new Error('no new group');
    expect(group.kind).toBe('people');
    expect(actionsOf(model.main.script)).toEqual([
      won,
      { ...one, into: group.id },
      equip(group.id, 'mail'),
      equip(group.id, 'mead'),
      equip(group.id, 'mead'),
    ]);
    expect(rows(model.main.script)).toEqual([
      [0, 1],
      [1, 4],
    ]);
    history.undo();
    expect(model.main.script).toBe(before);
    // A line of a group of its own keeps it, and the goods replace its equipment.
    const changed = equipPeople(
      withActions([ten('gp9'), equip('gp9', 'mail')]),
      'r4',
      0,
      ['boots'],
      'unused',
    );
    expect(actionsOf(changed.script)).toEqual([ten('gp9'), equip('gp9', 'boots')]);
    expect(actionsOf(equipPeople(changed.script, 'r4', 0, [], 'unused').script)).toEqual([ten('gp9')]);
  });

  it('moves and deletes with its line, and reappears as lines once the group no longer matches', () => {
    const script = withActions([won, ten('gp9'), equip('gp9', 'mail'), equip('gp9', 'mead')]);
    const moved = moveAction(script, 'r4', 1, 0).script;
    expect(actionsOf(moved)).toEqual([ten('gp9'), equip('gp9', 'mail'), equip('gp9', 'mead'), won]);
    expect(actionsOf(deleteLine(script, 'r4', 'actions', 1).script)).toEqual([won]);
    const regrouped = setLine(script, 'r4', 1, slotOfLine(ten('none'))).script;
    expect(rows(regrouped).map(([, count]) => count)).toEqual([1, 1, 1, 1]);
  });

  it('refuses goods for a shared group, and gives the line a group of its own, other lines kept', () => {
    const shared = withActions([ten('gp200'), equip('gp200', 'mail')]);
    expect(equipmentShared(shared, 'r4', 0)).toBe(true);
    expect(equipPeople(shared, 'r4', 0, ['mead'], 'Posiłki 1')).toMatchObject({
      refused: 'shared',
      script: shared,
    });
    const own = ownEquipmentGroup(shared, 'r4', 0, 'Posiłki 2');
    const group = own.script.groups.find((each) => each.label === 'Posiłki 2');
    if (group === undefined) throw new Error('no new group');
    expect(actionsOf(own.script)).toEqual([ten(group.id), equip('gp200', 'mail')]);
    expect(equipmentShared(own.script, 'r4', 0)).toBe(false);
  });

  it('is refused on a map that says it is a converted original, and absent for a job that holds nothing', () => {
    const holds = (job: string) => job.startsWith('soldier');
    const editor = { origin: { kind: 'editor' } } as const;
    const child = { profession: 'civilian', stage: 'child' } as const;
    expect(equipmentOffer(editor, one, holds, seatTribe)).toBe('offered');
    expect(equipmentOffer({ origin: { kind: 'original' } }, one, holds, seatTribe)).toBe('refused');
    expect(equipmentOffer(editor, { ...one, figure: child }, holds, seatTribe)).toBe('none');
    expect(equipmentOffer(editor, { ...one, figure: null }, holds, seatTribe)).toBe('none');
  });

  it('reads its goods as a placed person holds them, a later good of a slot taking the slot', () => {
    expect(outfitOf(['mead', 'mail', 'sword', 'boots', 'amulet'], slotOf)).toEqual({
      equipment: { armor: 'mail', boots: 'boots', misc: ['mead', 'amulet'] },
      others: ['sword'],
    });
    expect(outfitOf(['mail', 'boots', 'chain'], slotOf).equipment).toEqual({
      armor: 'chain',
      boots: 'boots',
    });
  });

  it('changes one place of its goods, every other good keeping its place in the order', () => {
    const goods = ['sword', 'mail', 'mead', 'chain', 'amulet'];
    // The armour the people wear is the later one; the earlier stays as it was.
    expect(equippedWith(goods, 'armor', 'mail', slotOf)).toEqual(['sword', 'mail', 'mead', 'mail', 'amulet']);
    expect(equippedWith(goods, 'armor', null, slotOf)).toEqual(['sword', 'mead', 'amulet']);
    expect(equippedWith(goods, 0, null, slotOf)).toEqual(['sword', 'mail', 'chain', 'amulet']);
    expect(equippedWith(goods, 1, 'mead', slotOf)).toEqual(['sword', 'mail', 'mead', 'chain', 'mead']);
    expect(equippedWith(goods, 'boots', 'boots', slotOf)).toEqual([...goods, 'boots']);
    expect(placedGoods(goods, slotOf)).toEqual(['mail', 'mead', 'chain', 'amulet']);
  });
});
