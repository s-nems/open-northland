import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { createStepWatch } from '../../src/history/step-watch.js';
import { commitScriptEdit, setRule } from '../../src/rules/index.js';
import { commitTextEdit, mapTexts, setText } from '../../src/texts/index.js';
import { openWithScript, rulesScript } from '../fixtures/rules.js';

/** The fixture's map with a watch over its main script and texts, heard on every change. */
function watched() {
  const { model } = openWithScript(rulesScript());
  const history = createHistory();
  const scope = model.main;
  const watch = createStepWatch(() => ({ script: scope.script, texts: scope.texts }), history);
  model.listen(() => watch.heard());
  const rename = (label: string) =>
    commitScriptEdit(model, history, setRule(scope.script, 'r1', { setting: 'label', value: label }));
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
    const translated = scope.texts;
    history.undo();
    expect(watch.before()).toEqual({ script: scope.script, texts: translated });
    rename('A');
    history.undo();
    rename('C');
    const afterC = scope.script;
    history.undo();
    expect(watch.before().script).toBe(afterC);
  });
});
