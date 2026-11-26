import { createHistory } from '@open-northland/editor/history';
import { commitScriptEdit, setRule } from '@open-northland/editor/rules';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { createStepWatch } from '../../../../src/entries/editor/shell/step-watch.js';

/** The fixture's map with a watch over its main script and texts, heard on every change. */
function watched() {
  const { model } = openWithScript(rulesScript());
  const history = createHistory();
  const scope = model.main;
  const watch = createStepWatch(() => ({ script: scope.script, strings: scope.strings }), history);
  model.listen(() => watch.heard());
  const rename = (label: string) =>
    commitScriptEdit(model, history, null, setRule(scope.script, 'r1', { setting: 'label', value: label }));
  return { model, history, scope, watch, rename };
}

describe('the documents before the last step', () => {
  it('are those the step undone or redone started from, never an older step’s', () => {
    const { history, scope, watch, rename } = watched();
    rename('A');
    const afterA = scope.script;
    rename('B');
    const afterB = scope.script;
    history.undo();
    expect(watch.before().script).toBe(afterB);
    history.redo();
    expect(watch.before().script).toBe(afterA);
  });

  it('follow a step of another stage, and a history a new edit cut after an undo', () => {
    const { model, history, scope, watch, rename } = watched();
    const entry = mapTexts(model).entryOf({ kind: 'record', subMap: null, text: 't1' });
    if (entry === undefined) throw new Error('no text t1');
    commitTextEdit(model, history, setText(model, entry, 'eng', 'Welcome'));
    const translated = scope.strings;
    history.undo();
    expect(watch.before()).toEqual({ script: scope.script, strings: translated });
    rename('A');
    history.undo();
    rename('C');
    const afterC = scope.script;
    history.undo();
    expect(watch.before().script).toBe(afterC);
  });
});
