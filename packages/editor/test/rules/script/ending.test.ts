import { MAP_GOAL_GOODS_MAX } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import { type EditorDocument, writeEditorDocument } from '../../../src/model/index.js';
import { commitEndingEdit } from '../../../src/rules/script/edit.js';
import { type EndingSetting, endingSeats, readEnding, setEnding } from '../../../src/rules/script/ending.js';
import { addLine, setLine } from '../../../src/rules/script/lines.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { editorDocument } from '../../fixtures/map.js';
import { endingNames, openWithScript, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';
import { SAVE_STAMP } from '../../support/save-stamps.js';

const LABEL = 'Koniec gry';
const NAMES = endingNames(LABEL);
const scenario = (): EditorDocument => editorDocument();
const skirmish = (): EditorDocument => ({ ...scenario(), kind: 'skirmish', ending: { choice: 'eliminate' } });
const timeLimit = (seconds: number, outcome: 'won' | 'lost' = 'won'): EndingSetting => ({
  choice: 'timeLimit',
  seconds,
  outcome,
});
const folders = (script: ScriptDocument) =>
  script.folders.map((folder) => [folder.id, folder.label, folder.rules.map((rule) => rule.id)]);
const withSeats = (seats: ScriptDocument['seats']): ScriptDocument => ({ ...rulesScript(), seats });

describe('how the match ends', () => {
  it('writes „Pokonanie rywali” as one rule on at start, in a folder of its own after the others', () => {
    const edit = setEnding(scenario(), rulesScript(), { choice: 'eliminate' }, NAMES);
    expect(folders(edit.script).at(-1)).toEqual(['f3', LABEL, ['r6']]);
    expect(ruleOf(edit.script, 'r6')).toEqual({
      id: 'r6',
      active: true,
      require: 'all',
      conditions: [
        { kind: 'seatDefeated', seat: 1 },
        { kind: 'seatDefeated', seat: 2 },
      ],
      actions: [{ kind: 'winMatch', seat: 0 }],
    });
    expect(edit.editor.ending).toEqual({ choice: 'eliminate', folder: 'f3' });
    expect(edit.step.key).toBe('rules.steps.ending');
    expect(readEnding(edit.editor, edit.script)).toEqual({
      choice: 'eliminate',
      setting: { choice: 'eliminate' },
      written: 'current',
      waiting: false,
    });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('leaves out of the rivals a seat that cannot die, which no rule could see out', () => {
    const seats = rulesScript().seats.map((row) =>
      row.seat === 2 ? { ...row, neverDies: true as const } : row,
    );
    const edit = setEnding(scenario(), withSeats(seats), { choice: 'eliminate' }, NAMES);
    expect(ruleOf(edit.script, 'r6').conditions).toEqual([{ kind: 'seatDefeated', seat: 1 }]);
  });

  it('writes the human player winning on goods, people or soldiers, and losing at a deadline', () => {
    const several = {
      choice: 'goods',
      goods: [
        { good: 'wood', amount: 200 },
        { good: 'stone', amount: 50 },
      ],
    } as const;
    const goods = setEnding(scenario(), rulesScript(), several, NAMES);
    expect(ruleOf(goods.script, 'r6')).toMatchObject({
      require: 'all',
      conditions: [
        { kind: 'goodsAmount', seat: 0, good: 'wood', amount: 200 },
        { kind: 'goodsAmount', seat: 0, good: 'stone', amount: 50 },
      ],
    });
    expect(readEnding(goods.editor, goods.script)).toMatchObject({ written: 'current', setting: several });
    // A rule of more goods than an ending lists is the author's own.
    const more = withRule(goods.script, 'r6', (rule) => ({
      ...rule,
      conditions: Array.from({ length: MAP_GOAL_GOODS_MAX + 1 }, () => ({
        kind: 'goodsAmount' as const,
        seat: 0,
        good: 'wood',
        amount: 1,
      })),
    }));
    expect(readEnding(goods.editor, more)).toMatchObject({ written: 'edited', setting: null });
    const soldiers = setEnding(scenario(), rulesScript(), { choice: 'soldiers', amount: 50 }, NAMES);
    expect(ruleOf(soldiers.script, 'r6').conditions).toEqual([{ kind: 'soldierCount', seat: 0, count: 50 }]);
    const deadline = setEnding(scenario(), rulesScript(), timeLimit(3600, 'lost'), NAMES);
    expect(ruleOf(deadline.script, 'r6')).toMatchObject({
      conditions: [{ kind: 'timePassed', seconds: 3600 }],
      actions: [{ kind: 'loseMatch', seat: 0 }, { kind: 'switchOffAllRules' }],
    });
    expect(readEnding(deadline.editor, deadline.script).setting).toEqual(timeLimit(3600, 'lost'));
    expect(() => setEnding(scenario(), rulesScript(), { choice: 'inhabitants', amount: 0 }, NAMES)).toThrow(
      RangeError,
    );
  });

  it('replaces its untouched folder in place, keeping the ids other rules name', () => {
    const first = setEnding(scenario(), rulesScript(), timeLimit(3600), NAMES);
    const shorter = setEnding(
      first.editor,
      first.script,
      timeLimit(1800, 'lost'),
      endingNames('Limit czasu'),
    );
    expect(folders(shorter.script).at(-1)).toEqual(['f3', LABEL, ['r6']]);
    expect(ruleOf(shorter.script, 'r6').conditions).toEqual([{ kind: 'timePassed', seconds: 1800 }]);
    expect(shorter.editor.ending).toEqual({ choice: 'timeLimit', folder: 'f3' });
    expect(shorter.removed).toEqual({ folder: null, lines: 0, rows: 0 });
    const goods = setEnding(
      shorter.editor,
      shorter.script,
      { choice: 'goods', goods: [{ good: 'wood', amount: 9 }] },
      endingNames('Towary'),
    );
    expect(folders(goods.script).at(-1)).toEqual(['f3', 'Towary', ['r6']]);
    expect(
      setEnding(
        goods.editor,
        goods.script,
        { choice: 'goods', goods: [{ good: 'wood', amount: 9 }] },
        endingNames('Towary'),
      ).script,
    ).toBe(goods.script);
  });

  it('keeps a folder the author edited, or removes it, as the author says', () => {
    const written = setEnding(scenario(), rulesScript(), timeLimit(3600), NAMES);
    const edited = addLine(written.script, 'r6', {
      list: 'conditions',
      line: { kind: 'seatDefeated', seat: 2 },
    });
    expect(readEnding(written.editor, edited.script)).toMatchObject({ written: 'edited', setting: null });
    expect(() => setEnding(written.editor, edited.script, timeLimit(600), NAMES)).toThrow('say whether');
    const kept = setEnding(written.editor, edited.script, timeLimit(600), NAMES, 'keep');
    expect(folders(kept.script).slice(-2)).toEqual([
      ['f3', LABEL, ['r6']],
      ['f4', LABEL, ['r7']],
    ]);
    expect(ruleOf(kept.script, 'r6')).toBe(ruleOf(edited.script, 'r6'));
    expect(kept.editor.ending).toEqual({ choice: 'timeLimit', folder: 'f4' });
    const removed = setEnding(written.editor, edited.script, timeLimit(600), NAMES, 'remove');
    expect(folders(removed.script).slice(-1)).toEqual([['f4', LABEL, ['r7']]]);
    expect(removed.removed).toEqual({ folder: 'f3', lines: 0, rows: 0 });
  });

  it('removes its untouched folder for „Własne reguły”, emptying the lines of other rules that named it', () => {
    const written = setEnding(scenario(), rulesScript(), timeLimit(3600), NAMES);
    const named = setLine(written.script, 'r4', 0, {
      list: 'conditions',
      line: { kind: 'ruleLastHeld', rule: 'r6' },
    });
    const own = setEnding(written.editor, named.script, { choice: 'ownRules' }, NAMES);
    expect(folders(own.script)).toEqual(folders(rulesScript()));
    expect(ruleOf(own.script, 'r4').conditions).toEqual([{ kind: 'ruleLastHeld', rule: null }]);
    expect(own.removed).toEqual({ folder: 'f3', lines: 1, rows: 0 });
    expect(own.editor.ending).toEqual({ choice: 'ownRules' });
  });

  it('keeps the only folder of a script, emptied and unnamed, when its ending rule goes', () => {
    const written = setEnding(scenario(), rulesScript(), timeLimit(3600), NAMES);
    const only = { ...written.script, folders: written.script.folders.slice(-1) };
    const own = setEnding(written.editor, only, { choice: 'ownRules' }, NAMES);
    expect(own.script.folders).toEqual([{ id: 'f3', rules: [] }]);
    expect(canonicalScript(own.script)).toStrictEqual(own.script);
  });

  it('writes nothing while the map lacks the players a choice names, and says it waits', () => {
    const alone = withSeats(
      rulesScript().seats.map((row) => (row.seat === 0 ? row : { ...row, control: 'none' as const })),
    );
    const edit = setEnding(scenario(), alone, { choice: 'eliminate' }, NAMES);
    expect(edit.script).toBe(alone);
    expect(edit.waiting).toBe(true);
    expect(edit.editor.ending).toEqual({ choice: 'eliminate' });
    expect(readEnding(edit.editor, edit.script)).toMatchObject({ written: 'none', waiting: true });
    // A time limit names no rival, yet a map of one player waits too.
    expect(setEnding(scenario(), alone, timeLimit(60), NAMES).script).toBe(alone);
    const noHuman = withSeats(rulesScript().seats.map((row) => ({ ...row, control: 'computer' as const })));
    expect(setEnding(scenario(), noHuman, timeLimit(60), NAMES).waiting).toBe(true);
  });

  it('reads a rule that differs from the one the seats on the map call for as the author’s', () => {
    const written = setEnding(scenario(), rulesScript(), { choice: 'eliminate' }, NAMES);
    // The author took a rival out of the written rule: nothing puts it back without asking.
    const trimmed = withRule(written.script, 'r6', (rule) => ({
      ...rule,
      conditions: rule.conditions.slice(0, 1),
    }));
    expect(readEnding(written.editor, trimmed).written).toBe('edited');
    expect(() => setEnding(written.editor, trimmed, { choice: 'eliminate' }, NAMES)).toThrow();
    // A seat that joined the map since reads the same way: the rule no longer sees every rival out.
    const joined = {
      ...written.script,
      seats: [
        ...written.script.seats,
        { seat: 3, control: 'computer', tribe: 'frank', color: 'green' } as const,
      ],
    };
    expect(readEnding(written.editor, joined).written).toBe('edited');
    const again = setEnding(written.editor, joined, { choice: 'eliminate' }, NAMES, 'remove');
    expect(
      ruleOf(again.script, 'r7').conditions.map((line) => line.kind === 'seatDefeated' && line.seat),
    ).toEqual([1, 2, 3]);
    // A map that lost the players the choice names reads the rule as written for others, and waits.
    const alone = { ...written.script, seats: written.script.seats.slice(0, 1) };
    expect(readEnding(written.editor, alone)).toMatchObject({ written: 'outdated', waiting: true });
  });

  it('leaves out of the rivals a seat allied with the human player at the start', () => {
    const allied: ScriptDocument = {
      ...rulesScript(),
      relations: [
        { from: 0, to: 2, stance: 'friend' },
        { from: 2, to: 0, stance: 'friend' },
      ],
    };
    expect(endingSeats(allied)).toEqual({ human: 0, rivals: [1], allies: [2] });
    const edit = setEnding(scenario(), allied, { choice: 'eliminate' }, NAMES);
    expect(ruleOf(edit.script, 'r6').conditions).toEqual([{ kind: 'seatDefeated', seat: 1 }]);
    expect(readEnding(edit.editor, edit.script).written).toBe('current');
  });

  it('writes a skirmish’s goods or people as one goal table row, where the last such row stood', () => {
    const table: ScriptDocument = { ...rulesScript(), victory: [{ kind: 'wonByRule' }] };
    const goods = setEnding(
      skirmish(),
      table,
      { choice: 'goods', goods: [{ good: 'wood', amount: 200 }] },
      NAMES,
    );
    expect(goods.script.victory).toEqual([
      { kind: 'wonByRule' },
      { kind: 'goods', goods: [{ good: 'wood', amount: 200 }] },
    ]);
    expect(goods.script.folders).toBe(table.folders);
    expect(goods.parts).toEqual(['seats']);
    expect(goods.editor.ending).toEqual({ choice: 'goods' });
    expect(readEnding(goods.editor, goods.script)).toMatchObject({
      written: 'current',
      setting: { goods: [{ amount: 200 }] },
    });
    const soldiers = setEnding(
      goods.editor,
      { ...goods.script, victory: [...goods.script.victory.reverse()] },
      { choice: 'soldiers', amount: 40 },
      NAMES,
    );
    expect(soldiers.script.victory).toEqual([
      { kind: 'inhabitants', count: 40, soldiers: true },
      { kind: 'wonByRule' },
    ]);
    const last = setEnding(soldiers.editor, soldiers.script, { choice: 'eliminate' }, NAMES);
    expect(last.script.victory).toEqual([{ kind: 'wonByRule' }]);
    const bare = setEnding(
      goods.editor,
      { ...rulesScript(), victory: [{ kind: 'goods', goods: [{ good: 'wood', amount: 5 }] }] },
      { choice: 'eliminate' },
      NAMES,
    );
    expect(bare.script.victory).toEqual([]);
    expect(() => setEnding(skirmish(), table, timeLimit(60), NAMES)).toThrow('no time limit');
    expect(canonicalScript(soldiers.script)).toStrictEqual(soldiers.script);
  });

  it('reads and writes a skirmish’s several goods as the one goal table row the shipped maps hold', () => {
    const goods = [
      { good: 'wood', amount: 200 },
      { good: 'stone', amount: 100 },
    ];
    const script: ScriptDocument = { ...rulesScript(), victory: [{ kind: 'goods', goods }] };
    const meta: EditorDocument = { ...skirmish(), ending: { choice: 'goods' } };
    expect(readEnding(meta, script)).toMatchObject({
      written: 'current',
      setting: { choice: 'goods', goods },
    });
    const more = setEnding(
      meta,
      script,
      { choice: 'goods', goods: [...goods, { good: 'gold', amount: 5 }] },
      NAMES,
    );
    expect(more.script.victory).toEqual([{ kind: 'goods', goods: [...goods, { good: 'gold', amount: 5 }] }]);
    expect(() => setEnding(meta, script, { choice: 'goods', goods: [] }, NAMES)).toThrow(RangeError);
  });

  it('asks about goal table rows the choice does not write, keeping them or replacing them', () => {
    const several: ScriptDocument['victory'] = [
      { kind: 'goods', goods: [{ good: 'wood', amount: 200 }] },
      { kind: 'goods', goods: [{ good: 'stone', amount: 100 }] },
      { kind: 'wonByRule' },
    ];
    const script: ScriptDocument = { ...rulesScript(), victory: several };
    const meta: EditorDocument = { ...skirmish(), ending: { choice: 'goods' } };
    expect(readEnding(meta, script)).toMatchObject({ written: 'edited', setting: null });
    const wood: EndingSetting = { choice: 'goods', goods: [{ good: 'wood', amount: 9 }] };
    expect(() => setEnding(meta, script, wood, NAMES)).toThrow('say whether');
    const kept = setEnding(meta, script, wood, NAMES, 'keep');
    expect(kept.script).toBe(script);
    expect(kept.removed).toEqual({ folder: null, lines: 0, rows: 0 });
    const replaced = setEnding(meta, script, wood, NAMES, 'remove');
    expect(replaced.script.victory).toEqual([
      { kind: 'goods', goods: [{ good: 'wood', amount: 9 }] },
      { kind: 'wonByRule' },
    ]);
    expect(replaced.removed).toEqual({ folder: null, lines: 0, rows: 2 });
    const mixed: ScriptDocument = {
      ...rulesScript(),
      victory: [
        { kind: 'goods', goods: [{ good: 'wood', amount: 200 }] },
        { kind: 'inhabitants', count: 50 },
      ],
    };
    expect(readEnding(meta, mixed).written).toBe('edited');
    expect(setEnding(meta, mixed, { choice: 'eliminate' }, NAMES, 'remove').removed.rows).toBe(2);
  });

  it('takes the rule a scenario wrote out of a skirmish, asking only when the author changed it', () => {
    const written = setEnding(scenario(), rulesScript(), { choice: 'eliminate' }, NAMES);
    const turned: EditorDocument = { ...written.editor, kind: 'skirmish' };
    expect(readEnding(turned, written.script)).toMatchObject({
      written: 'outdated',
      setting: { choice: 'eliminate' },
    });
    const last = setEnding(turned, written.script, { choice: 'eliminate' }, NAMES);
    expect(folders(last.script)).toEqual(folders(rulesScript()));
    expect(last.removed).toEqual({ folder: 'f3', lines: 0, rows: 0 });
    expect(last.editor.ending).toEqual({ choice: 'eliminate' });
    expect(readEnding(last.editor, last.script).written).toBe('current');
    const changed = addLine(written.script, 'r6', { list: 'actions', line: { kind: 'winMatch', seat: 1 } });
    expect(() => setEnding(turned, changed.script, { choice: 'eliminate' }, NAMES)).toThrow('say whether');
    const kept = setEnding(turned, changed.script, { choice: 'eliminate' }, NAMES, 'keep');
    expect(ruleOf(kept.script, 'r6')).toBe(ruleOf(changed.script, 'r6'));
    expect(kept.editor.ending).toEqual({ choice: 'eliminate' });
  });

  it('turns a skirmish’s goal table row into the rule of the same choice on a scenario', () => {
    const goods: EndingSetting = { choice: 'goods', goods: [{ good: 'wood', amount: 200 }] };
    const table: ScriptDocument = { ...rulesScript(), victory: [{ kind: 'wonByRule' }] };
    const row = setEnding(skirmish(), table, goods, NAMES);
    const turned: EditorDocument = { ...row.editor, kind: 'scenario' };
    expect(readEnding(turned, row.script)).toMatchObject({ written: 'outdated', setting: goods });
    const rule = setEnding(turned, row.script, goods, NAMES);
    expect(rule.script.victory).toEqual([{ kind: 'wonByRule' }]);
    expect(ruleOf(rule.script, 'r6').conditions).toEqual([
      { kind: 'goodsAmount', seat: 0, good: 'wood', amount: 200 },
    ]);
    expect(rule.removed).toEqual({ folder: null, lines: 0, rows: 1 });
    expect(rule.parts).toEqual(['rules', 'seats']);
    expect(readEnding(rule.editor, rule.script)).toMatchObject({ written: 'current', setting: goods });
  });

  it('commits the script and the editor`s document as one step, whose undo gives the loaded documents', () => {
    const { model, stored } = openWithScript(rulesScript());
    const history = createHistory();
    const edit = setEnding(model.editor, model.main.script, { choice: 'eliminate' }, NAMES);
    commitEndingEdit(model, history, edit);
    expect([model.editor, model.main.script]).toEqual([edit.editor, edit.script]);
    expect(history.nextUndo).toEqual({ name: edit.step, stage: 'rules', subMap: null });
    history.undo();
    // The store holds the editor's document the map opened with.
    const held = { ...stored, editor: writeEditorDocument(editorDocument()) };
    expect(saveDocuments(model, model.edited(0), held, SAVE_STAMP).writes).toEqual([]);
    history.redo();
    expect(model.editor).toBe(edit.editor);
    expect(() => commitEndingEdit(model, history, edit)).toThrow('another script');
    const later = setEnding(model.editor, model.main.script, timeLimit(600), NAMES);
    expect(() => commitEndingEdit(model, history, { ...later, baseEditor: edit.baseEditor })).toThrow(
      "another editor's document",
    );
  });

  it('refuses to write the ending rule once the rule ids ran out, both documents as they were', () => {
    const script = rulesScript();
    const [start, ...rest] = script.folders;
    if (start === undefined) throw new Error('no folders');
    const last = {
      ...script,
      folders: [{ ...start, rules: [...start.rules, { ...start.rules[0], id: 'r999999999' }] }, ...rest],
    } as typeof script;
    const meta = scenario();
    const edit = setEnding(meta, last, { choice: 'eliminate' }, NAMES);
    expect(edit).toMatchObject({ refused: 'noFreeId', script: last, editor: meta });
  });
});
