import { createHistory, createStepWatch } from '@open-northland/editor/history';
import {
  addLine,
  commitScriptAndTextsEdit,
  commitScriptEdit,
  scriptIndex,
  setLine,
  setObjective,
  setRule,
} from '@open-northland/editor/rules';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { changedByStep } from '../../../../src/stages/rules/opened/travel.js';

/** The fixture's rules with a watch on every change of the main map's documents, and what the last
 *  step changed as an undo or redo leaves it. */
function watched() {
  const { model } = openWithScript(rulesScript());
  const history = createHistory();
  const scope = model.main;
  const index = scriptIndex(scope);
  const watch = createStepWatch(() => ({ script: scope.script, texts: scope.texts }), history);
  model.listen((change) => {
    if (change.kind === 'document' && change.subMap === null) watch.heard();
  });
  /** The rule each text was written from, as the stage remembers it. */
  const writtenFrom = new Map<string, RuleId>();
  const changed = () => changedByStep(watch.before(), scope, index, (text) => writtenFrom.get(text));
  const rename = (rule: RuleId, label: string) =>
    commitScriptEdit(model, history, setRule(scope.script, rule, { setting: 'label', value: label }));
  const goal = (rule: RuleId, text: string) =>
    commitScriptAndTextsEdit(model, history, setObjective(scope.script, scope.texts, rule, 'pol', text));
  return { model, history, scope, changed, rename, goal, writtenFrom };
}

describe('what an undo or redo of the last step changed in the rules', () => {
  it('names the rule and the line or objective of the step undone or redone, not an older one', () => {
    const { model, history, scope, changed, rename, goal } = watched();
    goal('r2', 'Zbuduj osadę');
    rename('r1', 'Start');
    commitScriptEdit(
      model,
      history,
      addLine(scope.script, 'r3', { list: 'actions', line: { kind: 'winMatch', seat: 0 } }),
    );
    // A text-only step: r2 keeps its text id, its record changes.
    goal('r2', 'Zbuduj gród');
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objective' });
    history.redo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objective' });
    history.undo();
    history.undo();
    // The line that went names the line before it.
    expect(changed()).toEqual({ id: 'r3', focus: { list: 'actions', at: 1, field: null } });
    history.undo();
    expect(changed()).toEqual({ id: 'r1', focus: null });
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objective' });
  });

  it('names the field of a line or the switch of the state row the step changed', () => {
    const { model, history, scope, changed } = watched();
    const line = scope.script.folders[0]?.rules[0]?.actions[0];
    if (line?.kind !== 'showPage') throw new Error('no briefing line');
    commitScriptEdit(
      model,
      history,
      setLine(scope.script, 'r1', 0, { list: 'actions', line: { ...line, current: true } }),
    );
    history.undo();
    expect(changed()).toEqual({ id: 'r1', focus: { list: 'actions', at: 0, field: 'current' } });
    commitScriptEdit(model, history, setRule(scope.script, 'r1', { setting: 'skip', value: true }));
    history.undo();
    expect(changed()).toEqual({ id: 'r1', focus: 'skip' });
  });

  it('reads a step of another stage, and a history a new edit cut after an undo', () => {
    const { model, history, changed, rename, writtenFrom } = watched();
    // „Teksty reguł” writes t1, which r2's tribute line names first.
    const entry = mapTexts(model).entryOf({ kind: 'record', subMap: null, text: 't1' });
    if (entry === undefined) throw new Error('no text t1');
    commitTextEdit(model, history, setText(model, entry, 'eng', 'Welcome'));
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: { list: 'actions', at: 0, field: null } });
    // Written last from r4's objective, the shared text opens there while r4 still names it.
    writtenFrom.set('t1', 'r4');
    history.redo();
    expect(changed()).toEqual({ id: 'r4', focus: 'objective' });
    history.undo();
    rename('r1', 'Start');
    history.undo();
    rename('r5', 'Pogoda');
    history.undo();
    expect(changed()).toEqual({ id: 'r5', focus: null });
    // The map's name names no rule.
    const title = mapTexts(model).entryOf({ kind: 'title' });
    if (title === undefined) throw new Error('no title');
    commitTextEdit(model, history, setText(model, title, 'pol', 'Fiord'));
    history.undo();
    expect(changed()).toBeNull();
  });

  it('puts the keyboard on „Pokaż w celach misji” for a step that switched it', () => {
    const { model, history, scope, changed } = watched();
    commitScriptEdit(model, history, setRule(scope.script, 'r2', { setting: 'visible', value: true }));
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: 'visible' });
  });

  it('puts the keyboard on the counter or the countdown a goal text prints, for a step that set it', () => {
    const { model, history, scope, changed } = watched();
    commitScriptEdit(
      model,
      history,
      setRule(scope.script, 'r2', { setting: 'objectiveCountdown', value: 90 }),
    );
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objectiveCountdown' });
    commitScriptEdit(
      model,
      history,
      setRule(scope.script, 'r2', { setting: 'objectiveCounter', value: 'ct1' }),
    );
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objectiveCounter' });
    history.redo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objectiveCounter' });
  });

  it('puts the keyboard on the player a goal is listed for, for a step that set it', () => {
    const { model, history, scope, changed } = watched();
    commitScriptEdit(model, history, setRule(scope.script, 'r2', { setting: 'objectiveSeat', value: 0 }));
    history.undo();
    expect(changed()).toEqual({ id: 'r2', focus: 'objectiveSeat' });
  });
});
