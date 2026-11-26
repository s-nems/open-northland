import {
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  type ResultLine,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { commitScriptAndTextsEdit } from '../../../src/rules/script/edit.js';
import { addLine } from '../../../src/rules/script/lines.js';
import {
  addFolder,
  addRule,
  moveRule,
  type RuleSetting,
  ruleOf,
  setFolderLabel,
  setGoalText,
  setRule,
  withRule,
} from '../../../src/rules/script/rules.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

/** Each folder's rule ids, in run order. */
const layout = (script: ScriptDocument) =>
  script.folders.map((folder) => [folder.id, ...folder.rules.map((rule) => rule.id)]);

/** The longest label the format admits (FORMAT.md "Script document"). */
const LONGEST_LABEL = 256;
const TOO_LONG_NAME = 'x'.repeat(LONGEST_LABEL + 1);
const won: ResultLine = { op: 'MissionWon', player: 0 };

describe('rule edits', () => {
  it('adds a rule with the next free id at a place in a folder, on at start and firing once', () => {
    const edit = addRule(rulesScript(), { folder: 'f2', at: 1 });
    expect(edit.rule).toBe('r6');
    expect(layout(edit.script)).toEqual([
      ['f1', 'r1', 'r2', 'r3'],
      ['f2', 'r4', 'r6', 'r5'],
    ]);
    expect(ruleOf(edit.script, 'r6')).toEqual({
      id: 'r6',
      active: true,
      visible: false,
      require: 'all',
      conditions: [],
      actions: [],
    });
    expect(edit.step).toEqual({ key: 'rules.steps.newRule', params: {} });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('moves a rule within and across folders and keeps every id', () => {
    const across = moveRule(rulesScript(), 'r1', { folder: 'f2', at: 2 });
    expect(layout(across.script)).toEqual([
      ['f1', 'r2', 'r3'],
      ['f2', 'r4', 'r5', 'r1'],
    ]);
    const within = moveRule(rulesScript(), 'r3', { folder: 'f1', at: 0 });
    expect(layout(within.script)[0]).toEqual(['f1', 'r3', 'r1', 'r2']);
    expect(canonicalScript(across.script)).toStrictEqual(across.script);
    const script = rulesScript();
    expect(moveRule(script, 'r2', { folder: 'f1', at: 1 }).script).toBe(script);
  });

  it('sets a setting of a rule, leaving out an empty name and a rule that is not skipped', () => {
    let script = rulesScript();
    script = setRule(script, 'r1', { setting: 'label', value: '' }).script;
    script = setRule(script, 'r2', { setting: 'label', value: 'Fala' }).script;
    script = setRule(script, 'r2', { setting: 'skip', value: true }).script;
    script = setRule(script, 'r3', { setting: 'skip', value: false }).script;
    script = setRule(script, 'r4', { setting: 'goalText', value: undefined }).script;
    expect('label' in ruleOf(script, 'r1')).toBe(false);
    expect(ruleOf(script, 'r2')).toMatchObject({ label: 'Fala', skip: true });
    expect('skip' in ruleOf(script, 'r3')).toBe(false);
    expect('goalText' in ruleOf(script, 'r4')).toBe(false);
    expect(canonicalScript(script)).toStrictEqual(script);
    const step = (change: RuleSetting) => setRule(script, 'r5', change).step.key;
    expect(step({ setting: 'active', value: false })).toBe('rules.steps.switchOff');
    expect(step({ setting: 'visible', value: true })).toBe('rules.steps.showGoal');
    expect(step({ setting: 'skip', value: false })).toBe('rules.steps.restore');
    expect(step({ setting: 'label', value: 'Fala' })).toBe('rules.steps.label');
  });

  it('refuses a rule past the longest folder and a line past the longest list of the format', () => {
    const crowded = withRule(rulesScript(), 'r1', (rule) => ({
      ...rule,
      actions: Array.from({ length: MAX_LIST_ENTRIES }, () => won),
    }));
    expect(() => addLine(crowded, 'r1', { list: 'actions', line: won })).toThrow(RangeError);
    const script = rulesScript();
    const [start, end] = script.folders;
    const [model] = end?.rules ?? [];
    if (start === undefined || end === undefined || model === undefined) throw new Error('two folders');
    const rules = Array.from({ length: MAX_LONG_LIST_ENTRIES }, (_, n) => ({
      ...model,
      id: `r${n + 9}` as const,
    }));
    const long = { ...script, folders: [start, { ...end, rules }] };
    expect(() => addRule(long, { folder: 'f2', at: 0 })).toThrow(RangeError);
    expect(addRule(long, { folder: 'f1', at: 0 }).rule).toBe(`r${MAX_LONG_LIST_ENTRIES + 9}`);
  });

  it('refuses a name longer than a label, a place outside a folder and a rule the script lacks', () => {
    const script = rulesScript();
    expect(() => setRule(script, 'r1', { setting: 'label', value: TOO_LONG_NAME })).toThrow(RangeError);
    expect(() => addRule(script, { folder: 'f2', at: 3 })).toThrow(RangeError);
    expect(() => moveRule(script, 'r9', { folder: 'f1', at: 0 })).toThrow('no rule r9');
  });

  it('adds an empty folder with the next free id and names it', () => {
    const added = addFolder(rulesScript(), 1);
    expect(added.folder).toBe('f3');
    const named = setFolderLabel(added.script, 'f3', 'Fale');
    expect(named.script.folders.map(({ id, label }) => [id, label])).toEqual([
      ['f1', 'Start'],
      ['f3', 'Fale'],
      ['f2', 'Koniec'],
    ]);
    const unnamed = setFolderLabel(named.script, 'f1', undefined);
    expect('label' in (unnamed.script.folders[0] ?? {})).toBe(false);
    expect(canonicalScript(unnamed.script)).toStrictEqual(unnamed.script);
  });

  it('refuses a new rule or folder once their ids ran out, the script as it was', () => {
    const script = rulesScript();
    const last = {
      ...script,
      folders: script.folders.map((folder, at) =>
        at === 0
          ? {
              ...folder,
              id: 'f999999999' as const,
              rules: [{ ...folder.rules[0], id: 'r999999999' as const }],
            }
          : folder,
      ),
    } as typeof script;
    const rule = addRule(last, { folder: 'f2', at: 0 });
    expect(rule).toMatchObject({ rule: null, refused: 'noFreeId' });
    expect(rule.script).toBe(last);
    const folder = addFolder(last, 0);
    expect(folder).toMatchObject({ folder: null, refused: 'noFreeId' });
    expect(folder.script).toBe(last);
  });

  it('writes a rule its objective text with the rule as one undo step, a new text where it showed none', () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    const { strings } = model.main;
    const edit = setGoalText(model.main.script, strings, 'r1', 'pol', '  Zbuduj osadę ');
    expect(edit.refused).toBeNull();
    commitScriptAndTextsEdit(model, history, null, edit);
    expect(ruleOf(model.main.script, 'r1').goalText).toBe('t2');
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Zbuduj osadę' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.goalText');
    history.undo();
    expect('goalText' in ruleOf(model.main.script, 'r1')).toBe(false);
    expect(model.main.strings.texts).toEqual(strings.texts);
  });

  it('rewrites the text a rule shows in place, and an emptied text leaves the rule its record unused', () => {
    const { model } = openWithScript(rulesScript());
    const script = model.main.script;
    const rewritten = setGoalText(script, model.main.strings, 'r4', 'pol', 'Wygraj');
    expect(rewritten.script).toBe(script);
    expect(rewritten.records.get('t1')?.after).toEqual({ pol: 'Wygraj' });
    const emptied = setGoalText(script, model.main.strings, 'r4', 'pol', ' ');
    expect('goalText' in ruleOf(emptied.script, 'r4')).toBe(false);
    expect(emptied.records.size).toBe(0);
  });

  it('refuses a new objective text once the text ids ran out, and writes a text a hostile rule names that the map lacks', () => {
    const { model } = openWithScript(rulesScript());
    const script = model.main.script;
    const full = { ...model.main.strings, texts: { t999999999: { pol: 'Ostatni' } } };
    const refused = setGoalText(script, full, 'r1', 'pol', 'Cel');
    expect(refused).toMatchObject({ script, refused: 'noFreeId' });
    expect(refused.records.size).toBe(0);
    const missing = setGoalText(script, { ...model.main.strings, texts: {} }, 'r4', 'pol', 'Cel');
    expect(missing.records.get('t1')).toEqual({ before: undefined, after: { pol: 'Cel' } });
  });
});
