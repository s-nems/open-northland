import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  addFolder,
  addRule,
  moveRule,
  ruleOf,
  setFolderLabel,
  setRule,
} from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

/** Each folder's rule ids, in run order. */
const layout = (script: ScriptDocument) =>
  script.folders.map((folder) => [folder.id, ...folder.rules.map((rule) => rule.id)]);

/** The longest label the format admits (FORMAT.md "Script document"). */
const LONGEST_LABEL = 256;
const TOO_LONG_NAME = 'x'.repeat(LONGEST_LABEL + 1);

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
  });

  it('sets a setting of a rule, leaving out an empty name and a rule that is not skipped', () => {
    let script = rulesScript();
    script = setRule(script, 'r1', { setting: 'label', value: '' }).script;
    script = setRule(script, 'r2', { setting: 'label', value: 'Fala' }).script;
    script = setRule(script, 'r2', { setting: 'skip', value: true }).script;
    script = setRule(script, 'r3', { setting: 'skip', value: false }).script;
    script = setRule(script, 'r4', { setting: 'goalText', value: undefined }).script;
    script = setRule(script, 'r5', { setting: 'require', value: 'none' }).script;
    expect('label' in ruleOf(script, 'r1')).toBe(false);
    expect(ruleOf(script, 'r2')).toMatchObject({ label: 'Fala', skip: true });
    expect('skip' in ruleOf(script, 'r3')).toBe(false);
    expect('goalText' in ruleOf(script, 'r4')).toBe(false);
    expect(ruleOf(script, 'r5').require).toBe('none');
    expect(canonicalScript(script)).toStrictEqual(script);
    expect(setRule(script, 'r5', { setting: 'active', value: false }).step.key).toBe('rules.steps.active');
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
});
