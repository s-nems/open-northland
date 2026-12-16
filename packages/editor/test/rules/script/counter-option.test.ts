import { ScriptDocument, type TextId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { scopeOf } from '../../../src/model/index.js';
import { proposedOption, writeCounterOption } from '../../../src/rules/script/counter-option.js';
import { listedCounters, unshareCounter } from '../../../src/rules/script/counters.js';
import { commitScriptAndTextsEdit, commitScriptEdits } from '../../../src/rules/script/edit.js';
import { textUses } from '../../../src/texts/uses.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';

/** The fixture map sharing „Potwory” (sc1), started at 1, with a proposed option written. */
function withOption() {
  const script = ScriptDocument.parse({
    ...rulesScript(),
    sharedCounters: [{ id: 'sc1', label: 'Potwory', start: 1 }],
  });
  const { model } = openWithScript(script);
  const history = createHistory();
  const [counter] = model.main.script.sharedCounters ?? [];
  if (counter === undefined) throw new Error('the script shares a counter');
  const draft = proposedOption(counter, 'Potwory', (number) => `Wybór ${number}`);
  const { language } = model.meta;
  commitScriptAndTextsEdit(model, history, writeCounterOption(model.main, 'sc1', language, draft));
  const option = model.main.script.sharedCounters?.[0]?.option;
  if (option === undefined) throw new Error('the option is written');
  const words = (id: TextId) => model.main.texts.texts[id]?.[language];
  return { model, history, option, words, counter };
}

describe('the option of a counter', () => {
  it('is written with a text of its own for the title and each choice, in one undo step', () => {
    const { model, history, option, words, counter } = withOption();
    expect(words(option.title)).toBe('Potwory');
    expect(option.choices.map(({ value, title }) => [value, words(title)])).toEqual([
      [1, 'Wybór 1'],
      [2, 'Wybór 2'],
    ]);
    expect(textUses(model.main).get(option.title)).toEqual([{ kind: 'option', counter: 'sc1' }]);
    history.undo();
    expect(model.main.script.sharedCounters).toEqual([counter]);
    expect(words(option.title)).toBeUndefined();
  });

  it('keeps its other texts as one is typed again', () => {
    const { model, option, words } = withOption();
    const edit = writeCounterOption(model.main, 'sc1', model.meta.language, {
      ...option,
      title: { id: option.title, words: 'Siła potworów' },
    });
    expect([...edit.records.keys()]).toEqual([option.title]);
    expect(edit.script.sharedCounters?.[0]?.option).toEqual(option);
    expect(words(option.title)).toBe('Potwory');
  });

  it('stays with the main map’s counter when a shared one becomes each map’s own', () => {
    const { model, history, option } = withOption();
    // The main map names the counter in no rule, so only its sub-map keeps one, without the option.
    commitScriptEdits(model, history, SUB_MAP, unshareCounter(model, SUB_MAP, 'sc1'));
    const own = scopeOf(model, SUB_MAP).script.counters?.find(({ label }) => label === 'Potwory');
    expect(own).toBeDefined();
    expect(own?.option).toBeUndefined();
    expect(listedCounters(model.main.script).some((each) => each.option === option)).toBe(false);
  });

  it('takes the texts nothing else names with it, a choice’s alone or all of them', () => {
    const { model, option, counter } = withOption();
    const { language } = model.meta;
    const [first, second] = option.choices;
    if (first === undefined || second === undefined) throw new Error('two choices are proposed');
    // The title's text stays, as the choice left names it too.
    const shared = { title: option.title, choices: [{ value: 1, title: option.title }, second] };
    const fewer = writeCounterOption(model.main, 'sc1', language, shared);
    expect([...fewer.records].map(([id, { after }]) => [id, after])).toEqual([[first.title, undefined]]);
    const none = writeCounterOption(model.main, 'sc1', language, null);
    expect(none.script.sharedCounters).toEqual([counter]);
    expect([...none.records.keys()]).toEqual([option.title, first.title, second.title]);
  });
});
