import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import {
  moveRulesToFolder,
  skipRules,
  switchRulesAtStart,
} from '../../../../../src/entries/editor/stages/rules/bulk-edits.js';

const layout = (script: ScriptDocument) =>
  script.folders.map((folder) => `${folder.id}: ${folder.rules.map((rule) => rule.id).join(' ')}`);

describe('the bulk edits of the rule list', () => {
  it('make one undo step from the script in place, named after the first rule edit', () => {
    const script = rulesScript();
    const edit = skipRules(script, ['r2', 'r4'], true);
    expect(edit.base).toBe(script);
    expect(edit.step.key).toBe('rules.steps.skip');
    const skipped = edit.script.folders
      .flatMap((folder) => folder.rules)
      .filter((rule) => rule.skip === true);
    expect(skipped.map((rule) => rule.id)).toEqual(['r2', 'r4']);
    const back = skipRules(edit.script, ['r2', 'r4'], false).script;
    expect(back.folders.flatMap((folder) => folder.rules).some((rule) => rule.skip === true)).toBe(false);
  });

  it('switch the selection on or off at the start', () => {
    const edit = switchRulesAtStart(rulesScript(), ['r1', 'r3'], false);
    const active = edit.script.folders.flatMap((folder) => folder.rules).map((rule) => rule.active);
    expect(active).toEqual([false, false, false, true, true]);
  });

  it('move the selection to the end of a folder in run order, whatever order it was picked in', () => {
    const edit = moveRulesToFolder(rulesScript(), ['r5', 'r1', 'r2'], 'f2');
    expect(layout(edit.script)).toEqual(['f1: r3', 'f2: r4 r1 r2 r5']);
  });
});
