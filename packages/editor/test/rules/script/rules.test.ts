import {
  type ActionLine,
  MAX_RULE_LINES,
  MAX_SCRIPT_RULES,
  type ScriptDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { duplicateRules } from '../../../src/rules/script/duplicate.js';
import { readEnding, setEnding } from '../../../src/rules/script/ending.js';
import { addLine } from '../../../src/rules/script/lines.js';
import {
  addFolder,
  addRule,
  doneAtStart,
  moveRule,
  type RuleSetting,
  removeFolder,
  ruleOf,
  setFolderLabel,
  setRule,
  withRule,
} from '../../../src/rules/script/rules.js';
import { editorDocument } from '../../fixtures/map.js';
import { endingNames, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

/** Each folder's rule ids, in run order. */
const layout = (script: ScriptDocument) =>
  script.folders.map((folder) => [folder.id, ...folder.rules.map((rule) => rule.id)]);

/** The longest label the format admits (MAP-FORMAT.md "Script document"). */
const LONGEST_LABEL = 256;
const TOO_LONG_NAME = 'x'.repeat(LONGEST_LABEL + 1);
const won: ActionLine = { kind: 'winMatch', seat: 0 };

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
    script = setRule(script, 'r4', { setting: 'objective', value: undefined }).script;
    expect('label' in ruleOf(script, 'r1')).toBe(false);
    expect(ruleOf(script, 'r2')).toMatchObject({ label: 'Fala', skip: true });
    expect('skip' in ruleOf(script, 'r3')).toBe(false);
    expect('objective' in ruleOf(script, 'r4')).toBe(false);
    expect(canonicalScript(script)).toStrictEqual(script);
    const step = (change: RuleSetting) => setRule(script, 'r5', change).step.key;
    expect(step({ setting: 'active', value: false })).toBe('rules.steps.switchOff');
    expect(step({ setting: 'visible', value: true })).toBe('rules.steps.showGoal');
    expect(step({ setting: 'skip', value: false })).toBe('rules.steps.restore');
    expect(step({ setting: 'label', value: 'Fala' })).toBe('rules.steps.label');
  });

  it('refuses a rule past the most of a script, all folders together, and a line past the most of a rule', () => {
    const crowded = withRule(rulesScript(), 'r1', (rule) => ({
      ...rule,
      actions: Array.from({ length: MAX_RULE_LINES }, () => won),
    }));
    expect(() => addLine(crowded, 'r1', { list: 'actions', line: won })).toThrow(RangeError);
    const script = rulesScript();
    const [start, end] = script.folders;
    const [model] = end?.rules ?? [];
    if (start === undefined || end === undefined || model === undefined) throw new Error('two folders');
    const rules = (length: number) =>
      Array.from({ length }, (_, n) => ({ ...model, id: `r${n + 9}` as const }));
    const spare = MAX_SCRIPT_RULES - start.rules.length;
    const full = { ...script, folders: [start, { ...end, rules: rules(spare) }] };
    // The other folder is full only together with this one; the script stays as it was.
    const refused = addRule(full, { folder: 'f1', at: 0 });
    expect([refused.rule, refused.refused, refused.script]).toEqual([null, 'listFull', full]);
    const copied = duplicateRules(full, ['r1']);
    expect([copied.copies, copied.refused, copied.script]).toEqual([[], 'listFull', full]);
    const roomy = { ...script, folders: [start, { ...end, rules: rules(spare - 1) }] };
    expect(addRule(roomy, { folder: 'f1', at: 0 }).rule).toBe(`r${spare + 8}`);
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

  it('removes a folder, its rules joined to the folder before it, or after it for the first', () => {
    const script = rulesScript();
    const meta = editorDocument();
    const order = (of: typeof script) =>
      of.folders.map((folder) => [folder.id, folder.rules.map((rule) => rule.id).join(' ')]);
    expect(order(removeFolder(meta, script, 'f2').script)).toEqual([['f1', 'r1 r2 r3 r4 r5']]);
    expect(order(removeFolder(meta, script, 'f1').script)).toEqual([['f2', 'r1 r2 r3 r4 r5']]);
    expect(removeFolder(meta, script, 'f2').step.key).toBe('rules.steps.removeFolder');
    expect(() => removeFolder(meta, removeFolder(meta, script, 'f2').script, 'f1')).toThrow(RangeError);
  });

  it("lets go of the ending folder it removes, so a later folder of that id stays the author's", () => {
    const written = setEnding(
      editorDocument(),
      rulesScript(),
      { choice: 'eliminate' },
      endingNames('Koniec'),
    );
    expect(written.editor.ending).toEqual({ choice: 'eliminate', folder: 'f3' });
    // The ending's rule r6 joins f2 and stays the author's own rule.
    const removed = removeFolder(written.editor, written.script, 'f3');
    expect([removed.editor.ending, removed.baseEditor]).toEqual([{ choice: 'eliminate' }, written.editor]);
    expect(readEnding(removed.editor, removed.script).written).toBe('none');
    // A new folder takes the free id f3 again; writing the ending again keeps r6 and its new folder.
    const added = addFolder(removed.script, removed.script.folders.length);
    expect(added.folder).toBe('f3');
    const again = setEnding(removed.editor, added.script, { choice: 'eliminate' }, endingNames('Koniec'));
    const rules = again.script.folders.flatMap((folder) => folder.rules.map((rule) => rule.id));
    expect(rules).toContain('r6');
    expect(again.editor.ending.folder).not.toBe('f3');
    expect(again.script.folders.find((folder) => folder.id === 'f3')?.rules).toEqual([]);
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
});

describe('a rule „już zadziałała” reads as done from the start', () => {
  it('is one without conditions, one waiting for none of them, or one the game plays empty', () => {
    const rule = ruleOf(rulesScript(), 'r1');
    expect(doneAtStart(rule)).toBeNull();
    expect(doneAtStart({ ...rule, conditions: [] })).toBe('noConditions');
    expect(doneAtStart({ ...rule, require: 'none' })).toBe('noneOf');
    expect(doneAtStart({ ...rule, skip: true })).toBe('skipped');
    // Any of no conditions never holds, so the rule waits.
    expect(doneAtStart({ ...rule, conditions: [], require: 'any' })).toBeNull();
  });
});
