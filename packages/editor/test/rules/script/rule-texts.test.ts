import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { commitScriptAndTextsEdit } from '../../../src/rules/script/edit.js';
import { ownText, setObjective } from '../../../src/rules/script/rule-texts.js';
import { ruleOf } from '../../../src/rules/script/rules.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';

describe('the texts a rule names', () => {
  it('writes a rule its objective text with the rule as one undo step, a new text where it showed none', () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    const { strings } = model.main;
    const edit = setObjective(model.main.script, strings, 'r1', 'pol', '  Zbuduj osadę ');
    expect(edit.refused).toBeNull();
    commitScriptAndTextsEdit(model, history, edit);
    expect(ruleOf(model.main.script, 'r1').objective).toBe('t2');
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Zbuduj osadę' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.objective');
    history.undo();
    expect('objective' in ruleOf(model.main.script, 'r1')).toBe(false);
    expect(model.main.strings.texts).toEqual(strings.texts);
  });

  it('rewrites the text a rule shows in place, and an emptied text leaves the rule its record unused', () => {
    const { model } = openWithScript(rulesScript());
    const script = model.main.script;
    const rewritten = setObjective(script, model.main.strings, 'r4', 'pol', 'Wygraj');
    expect(rewritten.script).toBe(script);
    expect(rewritten.records.get('t1')?.after).toEqual({ pol: 'Wygraj' });
    const emptied = setObjective(script, model.main.strings, 'r4', 'pol', ' ');
    expect('objective' in ruleOf(emptied.script, 'r4')).toBe(false);
    expect(emptied.records.size).toBe(0);
  });

  it('refuses a new objective text once the text ids ran out, and writes a text a hostile rule names that the map lacks', () => {
    const { model } = openWithScript(rulesScript());
    const script = model.main.script;
    const full = { ...model.main.strings, texts: { t999999999: { pol: 'Ostatni' } } };
    const refused = setObjective(script, full, 'r1', 'pol', 'Cel');
    expect(refused).toMatchObject({ script, refused: 'noFreeId' });
    expect(refused.records.size).toBe(0);
    const missing = setObjective(script, { ...model.main.strings, texts: {} }, 'r4', 'pol', 'Cel');
    expect(missing.records.get('t1')).toEqual({ before: undefined, after: { pol: 'Cel' } });
  });

  it('gives an objective a copy of its own text in every language, the others keeping the shared one', () => {
    // t1 is r2's tribute text and r4's objective.
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    model.setDocument(
      null,
      'strings',
      { ...model.main.strings, texts: { t1: { pol: 'Witaj', eng: 'Welcome' } } },
      ['texts'],
    );
    const edit = ownText(model.main.script, model.main.strings, { rule: 'r4', at: 'goal' });
    expect(edit.step.key).toBe('rules.steps.ownText');
    commitScriptAndTextsEdit(model, history, edit);
    expect(ruleOf(model.main.script, 'r4').objective).toBe('t2');
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Witaj', eng: 'Welcome' });
    expect(ruleOf(model.main.script, 'r2').actions[0]).toMatchObject({ text: 't1' });
    history.undo();
    expect([ruleOf(model.main.script, 'r4').objective, model.main.strings.texts.t2]).toEqual([
      't1',
      undefined,
    ]);
  });

  it("gives a line's text field a copy of its own, and refuses once the text ids ran out", () => {
    const { model } = openWithScript(rulesScript());
    const place = { rule: 'r2', at: 'line', list: 'actions', index: 0, field: 'text' } as const;
    const edit = ownText(model.main.script, model.main.strings, place);
    expect(ruleOf(edit.script, 'r2').actions[0]).toMatchObject({ kind: 'openTribute', text: 't2' });
    expect(edit.records.get('t2')).toEqual({ before: undefined, after: { pol: 'Witaj' } });
    const full = {
      ...model.main.strings,
      texts: { ...model.main.strings.texts, t999999999: { pol: 'Ostatni' } },
    };
    const refused = ownText(model.main.script, full, place);
    expect(refused).toMatchObject({ script: model.main.script, refused: 'noFreeId' });
  });

  it('leaves a place as it is that names no text the map holds, as a script from another player may', () => {
    const { model } = openWithScript(rulesScript());
    const script = model.main.script;
    const empty = { ...model.main.strings, texts: {} };
    expect(ownText(script, empty, { rule: 'r4', at: 'goal' })).toMatchObject({ script, refused: null });
    expect(ownText(script, model.main.strings, { rule: 'r1', at: 'goal' }).script).toBe(script);
    const raw = { rule: 'r5', at: 'line', list: 'conditions', index: 1, field: 'text' } as const;
    expect(ownText(script, model.main.strings, raw).script).toBe(script);
  });
});
