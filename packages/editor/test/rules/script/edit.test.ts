import { ScriptDocument, writeMapDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import type { ModelChange } from '../../../src/model/index.js';
import { setSiegeNotice } from '../../../src/rules/modules/siege-notices.js';
import { deleteRules } from '../../../src/rules/script/delete.js';
import {
  commitScriptAndPageEdit,
  commitScriptAndTextsEdit,
  commitScriptEdit,
} from '../../../src/rules/script/edit.js';
import { setLine } from '../../../src/rules/script/lines.js';
import { addFolder, ruleOf, setRule } from '../../../src/rules/script/rules.js';
import { addPage } from '../../../src/texts/pages.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { largeScript, openWithScript, rulesScript } from '../../fixtures/rules.js';
import { siegeScript } from '../../fixtures/siege.js';

const SAVED = { release: '0.9.1', at: '2026-11-02T10:00:00Z' };

describe('committing a script edit', () => {
  it('undoes an edit as one named step of the rules stage, leaving the documents as they were loaded', () => {
    const { model, stored } = openWithScript(rulesScript());
    const history = createHistory();
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const edit = deleteRules(model.main.script, ['r2'], 'clear');
    commitScriptEdit(model, history, edit);

    expect(model.main.script).toBe(edit.script);
    expect(history.nextUndo).toEqual({ name: edit.step, stage: 'rules', subMap: null });
    expect(heard).toEqual([{ kind: 'document', subMap: null, document: 'script', parts: ['rules'] }]);
    history.undo();
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
    history.redo();
    expect(model.main.script).toBe(edit.script);
  });

  it("commits an edit of a sub-map's script to that sub-map, the scope its script names", () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    const sub = model.subMaps.get(SUB_MAP);
    if (sub === undefined) throw new Error('the fixture holds a sub-map');
    const main = model.main.script;
    const edit = addFolder(sub.script, sub.script.folders.length);
    commitScriptEdit(model, history, edit);
    expect([model.subMaps.get(SUB_MAP)?.script, model.main.script]).toEqual([edit.script, main]);
    expect(history.nextUndo).toEqual({ name: edit.step, stage: 'rules', subMap: SUB_MAP });
  });

  it('refuses an edit made from an older script, which would undo the edits in between', () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    const stale = setRule(model.main.script, 'r1', { setting: 'visible', value: true });
    commitScriptEdit(model, history, setRule(model.main.script, 'r2', { setting: 'label', value: 'Fala' }));
    expect(() => commitScriptEdit(model, history, stale)).toThrow('another script');
    expect(ruleOf(model.main.script, 'r2').label).toBe('Fala');
  });

  it('refuses a text edit made from older texts, which would undo the texts written in between', () => {
    const { model } = openWithScript(siegeScript());
    const history = createHistory();
    const notice = (text: string) =>
      setSiegeNotice(model.main.script, model.main.strings, { at: 'attacks' }, 'title', 'pol', text);
    const stale = notice('Atak');
    commitScriptAndTextsEdit(model, history, notice('Fala'));
    expect(() => commitScriptAndTextsEdit(model, history, stale)).toThrow('another strings document');
    expect(model.main.strings.texts.t1).toEqual({ pol: 'Fala' });
  });

  it('records no step for an edit that changed nothing', () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    commitScriptEdit(model, history, setRule(model.main.script, 'r1', { setting: 'active', value: true }));
    expect(history.nextUndo).toBeNull();
    expect(model.generation).toBe(0);
  });

  it('holds in a step only what the edit changed, so edits of a large script fit a small budget', () => {
    const { model } = openWithScript(largeScript());
    const wholeScript = writeMapDocument(ScriptDocument, model.main.script).length;
    // Room for a few rules' text, a fraction of the whole script's.
    const history = createHistory({ maxSteps: 200, maxBytes: wholeScript / 10 });
    for (const id of ['r1', 'r2', 'r3'] as const) {
      commitScriptEdit(model, history, setRule(model.main.script, id, { setting: 'visible', value: true }));
    }
    expect([history.undo(), history.undo(), history.undo()].every((step) => step !== null)).toBe(true);
  });

  it('makes a briefing page and names it in a line as one step, named as the page', () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    const made = addPage(model, null, (n) => `Strona ${n}`);
    if (made === null) throw new Error('no page made');
    const show = { op: 'PlayCutscene', page: made.page, replay: false } as const;
    const line = setLine(model.main.script, 'r1', 0, { list: 'actions', line: show });
    const before = { script: model.main.script, briefing: model.main.briefing };
    commitScriptAndPageEdit(model, history, line, made.edit);
    expect(model.main.briefing.pages.at(-1)?.id).toBe(made.page);
    expect(ruleOf(model.main.script, 'r1').actions[0]).toEqual(show);
    expect(history.nextUndo).toEqual({ name: made.edit.step, stage: 'rules', subMap: null });
    history.undo();
    expect({ script: model.main.script, briefing: model.main.briefing }).toEqual(before);
  });
});
