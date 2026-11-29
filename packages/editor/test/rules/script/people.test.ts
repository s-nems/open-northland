import type { EquipCategory } from '@open-northland/data';
import type { ResultLine, ScriptDocument, TypedResult } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { commitScriptEdit } from '../../../src/rules/script/edit.js';
import { deleteLine, moveAction, setLine } from '../../../src/rules/script/lines.js';
import {
  equipmentOf,
  equipmentOffer,
  equipmentShared,
  equipPeople,
  outfitGoods,
  outfitOf,
  ownEquipmentGroup,
} from '../../../src/rules/script/people.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { actionRowSentence } from '../../../src/rules/sentences/rule.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { filledSlot } from '../../../src/rules/slots.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { testContext } from '../../support/rule-vocabulary.js';

const one: TypedResult = {
  op: 'SetHuman',
  player: 0,
  tribe: 'viking',
  job: 'soldier_sword_short',
  point: 'p1',
  people: 'untagged',
  behaviour: 0,
};
const ten = (people: string): TypedResult => ({ ...one, op: 'SetHumanX', people, amount: 10 }) as TypedResult;
const equip = (people: string, good: string): ResultLine =>
  ({ op: 'EquipHumans', people, good }) as ResultLine;
const won: ResultLine = { op: 'MissionWon', player: 0 };

/** The slots of the test's goods: mail and boots, two carried goods and a weapon. */
const SLOTS: Readonly<Record<string, EquipCategory>> = {
  mail: 'armor',
  boots: 'boots',
  mead: 'misc',
  amulet: 'misc',
  sword: 'weapon',
};
const slotOf = (good: string) => SLOTS[good];

/** The fixture with rule `r4` running `actions`. */
const withActions = (actions: readonly ResultLine[]): ScriptDocument =>
  withRule(rulesScript(), 'r4', (rule) => ({ ...rule, actions: [...actions] }));
const actionsOf = (script: ScriptDocument) => ruleOf(script, 'r4').actions;
const rows = (actions: readonly ResultLine[]) =>
  actionRows(actions).map(({ index, count }) => [index, count]);
const slotOfLine = (line: TypedResult) => ({ list: 'actions', line }) as const;
const seatTribe = { seatTribe: () => 'viking' };

describe('a line that gives people', () => {
  it('switches between one person and a count without losing its other slots', () => {
    const counted = filledSlot(slotOfLine(one), { amount: 10 }, seatTribe).line;
    expect(counted).toEqual({ ...one, op: 'SetHumanX', amount: 10 });
    expect(filledSlot(slotOfLine(counted), { amount: 1 }, seatTribe).line).toEqual(one);
    // A map's counted line of one keeps its form until the author changes the count.
    const kept = { ...counted, amount: 1 } as TypedResult;
    expect(filledSlot(slotOfLine(kept), { amount: 1 }, seatTribe).line).toEqual(kept);
  });

  it('keeps its equipment after it when its count changes it into the other line', () => {
    const script = withActions([won, ten('g1'), equip('g1', 'mail')]);
    const single = filledSlot(slotOfLine(ten('g1')), { amount: 1 }, seatTribe);
    const next = setLine(script, 'r4', 1, single).script;
    expect(actionsOf(next)).toEqual([won, { ...one, people: 'g1' }, equip('g1', 'mail')]);
    expect(rows(actionsOf(next))).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });
});

describe('the equipment of a line that gives people', () => {
  it('folds the equip lines right after it that give its own group a good, read in a map as it opens', () => {
    const actions = [ten('g1'), equip('g1', 'mail'), equip('g1', 'mead'), equip('g2', 'mead'), won];
    expect(rows(actions)).toEqual([
      [0, 3],
      [3, 1],
      [4, 1],
    ]);
    expect(equipmentOf(actions, 0)).toEqual(['mail', 'mead']);
    // Everyone never given a group is no group of the line's own, and a line between breaks the run.
    expect(rows([ten('untagged'), equip('g1', 'mail')])).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(rows([ten('g1'), won, equip('g1', 'mail')]).map(([, count]) => count)).toEqual([1, 1, 1]);
  });

  it('reads its goods after the line, a good given more than once once with its count', () => {
    const context = testContext();
    const actions = [ten('g1'), equip('g1', 'mail'), equip('g1', 'mead'), equip('g1', 'mead')];
    const [row] = actionRows(actions);
    if (row === undefined) throw new Error('no row');
    expect(sentenceText(actionRowSentence(actions, row, context))).toContain(
      ' equipment=good:mail, 2xgood:mead',
    );
    const [bare] = actionRows([ten('g1')]);
    if (bare === undefined) throw new Error('no row');
    expect(sentenceText(actionRowSentence([ten('g1')], bare, context))).not.toContain('equipment');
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
      { ...one, people: group.id },
      equip(group.id, 'mail'),
      equip(group.id, 'mead'),
      equip(group.id, 'mead'),
    ]);
    history.undo();
    expect(model.main.script).toBe(before);
    // A line of a group of its own keeps it, and the goods replace its equipment.
    const changed = equipPeople(withActions([ten('g1'), equip('g1', 'mail')]), 'r4', 0, ['boots'], 'unused');
    expect(actionsOf(changed.script)).toEqual([ten('g1'), equip('g1', 'boots')]);
    expect(actionsOf(equipPeople(changed.script, 'r4', 0, [], 'unused').script)).toEqual([ten('g1')]);
  });

  it('moves and deletes with its line, and reappears as lines once the group no longer matches', () => {
    const script = withActions([won, ten('g1'), equip('g1', 'mail'), equip('g1', 'mead')]);
    const moved = moveAction(script, 'r4', 1, 0).script;
    expect(actionsOf(moved)).toEqual([ten('g1'), equip('g1', 'mail'), equip('g1', 'mead'), won]);
    expect(actionsOf(deleteLine(script, 'r4', 'actions', 1).script)).toEqual([won]);
    const regrouped = setLine(script, 'r4', 1, slotOfLine(ten('untagged'))).script;
    expect(rows(actionsOf(regrouped))).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
    ]);
  });

  it('says when the goods reach others of its group, and gives its people a group of their own', () => {
    // Person u1 stands in g1 on the map.
    const shared = withActions([ten('g1'), equip('g1', 'mail')]);
    expect(equipmentShared(shared, 'r4', 0)).toBe(true);
    const withNew = { ...shared, groups: [...shared.groups, { id: 'g9', kind: 'people', number: 9 }] };
    const alone = withRule(withNew as ScriptDocument, 'r4', (rule) => ({
      ...rule,
      actions: [ten('g9'), equip('g9', 'mail')],
    }));
    expect(equipmentShared(alone, 'r4', 0)).toBe(false);
    const another = withRule(alone, 'r1', (rule) => ({ ...rule, actions: [...rule.actions, ten('g9')] }));
    expect(equipmentShared(another, 'r4', 0)).toBe(true);
    const own = ownEquipmentGroup(shared, 'r4', 0, 'Posiłki 2');
    const group = own.script.groups.find((each) => each.label === 'Posiłki 2');
    if (group === undefined) throw new Error('no new group');
    expect(actionsOf(own.script)).toEqual([ten(group.id), equip(group.id, 'mail')]);
    expect(equipmentShared(own.script, 'r4', 0)).toBe(false);
  });

  it('is refused on a map that says it is a converted original, and absent for a job that holds nothing', () => {
    const holds = (job: string) => job.startsWith('soldier');
    expect(equipmentOffer({ origin: { kind: 'editor' } }, one, holds)).toBe('offered');
    expect(equipmentOffer({ origin: { kind: 'original' } }, one, holds)).toBe('refused');
    expect(equipmentOffer({ origin: { kind: 'editor' } }, { ...one, job: 'child_male' }, holds)).toBe('none');
    expect(equipmentOffer({ origin: { kind: 'editor' } }, { ...one, job: null }, holds)).toBe('none');
  });

  it('reads its goods as a placed person holds them and writes them back in the order of the slots', () => {
    const outfit = outfitOf(['mead', 'mail', 'sword', 'boots', 'amulet'], slotOf);
    expect(outfit).toEqual({
      equipment: { armor: 'mail', boots: 'boots', misc: ['mead', 'amulet'] },
      others: ['sword'],
    });
    expect(outfitGoods(outfit)).toEqual(['mail', 'boots', 'mead', 'amulet', 'sword']);
    // A later good of a slot takes it, as the game gives the goods in order.
    expect(outfitOf(['mail', 'boots', 'mail'], slotOf).equipment).toEqual({ armor: 'mail', boots: 'boots' });
  });
});
