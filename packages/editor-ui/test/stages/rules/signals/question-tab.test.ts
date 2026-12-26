// @vitest-environment jsdom

import { MISSION_QUESTION_MAX_ANSWERS } from '@open-northland/data';
import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  addThing,
  buttonNamed,
  click,
  key,
  openRulesStage,
  pickChoice,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

/** The fixture with question „Druid” titled by t1, offering t1 twice with a sword on the first, asked of
 *  seat 0 by r3 and its second answer waited for in r5. */
function withQuestion(): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    questions: [
      { id: 'q1', label: 'Druid', title: 't1', answers: [{ text: 't1', icon: 'sword' }, { text: 't1' }] },
    ],
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => {
        if (rule.id === 'r3')
          return { ...rule, actions: [...rule.actions, { kind: 'askQuestion', question: 'q1', seat: 0 }] };
        if (rule.id === 'r5')
          return {
            ...rule,
            conditions: [
              ...rule.conditions,
              { kind: 'questionAnswered', question: 'q1', answer: 2, seat: 0 },
            ],
          };
        return rule;
      }),
    })),
  });
}

/** A picture file of the map, labelled „Druid”. */
const PORTRAIT = 'abcdef0123456789';

async function openQuestions(script: ScriptDocument = withQuestion(), pictured = false) {
  const opened = await openRulesStage(script);
  if (pictured) {
    const { model } = opened;
    const portrait = {
      id: PORTRAIT,
      type: 'image/png',
      bytes: 2048,
      width: 64,
      height: 64,
      label: 'Druid',
    } as const;
    model.setMeta({ ...model.meta, assets: [...model.meta.assets, portrait] }, []);
  }
  click(tabNamed('Akcje'));
  click(partNamed('Wybory'));
  return opened;
}

function tabNamed(name: string): Element {
  const tab = [...document.querySelectorAll('.on-tab')].find((each) => each.textContent?.startsWith(name));
  if (tab === undefined) throw new Error(`no tab ${name}`);
  return tab;
}
/** The side of the switch of „Akcje” whose words start with `name`. */
function partNamed(name: string): Element {
  const part = [...document.querySelectorAll('.editor-actions__parts button')].find((each) =>
    each.textContent?.startsWith(name),
  );
  if (part === undefined) throw new Error(`no part ${name}`);
  return part;
}

const form = () => {
  const found = document.querySelector<HTMLElement>(
    '.editor-thing-detail:not([hidden]) > .editor-thing:not([hidden])',
  );
  if (found === null) throw new Error('no form shown');
  return found;
};
const keyed = <Node extends HTMLElement = HTMLElement>(name: string) =>
  form().querySelector<Node>(`[data-key="${name}"]`) as Node;
/** Types `text` into the field keyed `name` and keeps it with Enter. */
function type(name: string, text: string): void {
  const field = keyed<HTMLInputElement>(name);
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input'));
  key(field, { key: 'Enter' });
}

/** Write `text` into a field of several lines, where Enter breaks the line and leaving settles. */
function typeLines(name: string, text: string): void {
  const field = keyed<HTMLTextAreaElement>(name);
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('change'));
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Wybory part of the Akcje tab', () => {
  it('adds a question with a title and two answers as new texts in one undo step', async () => {
    const { model, history, stage } = await openQuestions(rulesScript());
    addThing('Wybór');
    expect(model.main.script.questions).toEqual([
      { id: 'q1', title: 't2', answers: [{ text: 't3' }, { text: 't4' }] },
    ]);
    expect([2, 3, 4].map((n) => model.main.texts.texts[`t${n}`])).toEqual([
      { pol: 'Wybór 1' },
      { pol: 'Opcja 1' },
      { pol: 'Opcja 2' },
    ]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.newQuestion');
    history.undo();
    stage.travelled();
    expect([model.main.script.questions, model.main.texts.texts.t2]).toEqual([undefined, undefined]);
  });

  it('writes its texts, an answer and its picture and what a computer picks, each one undo step', async () => {
    const { model, history } = await openQuestions(rulesScript());
    addThing('Wybór');
    const question = () => model.main.script.questions?.[0];
    type('question.title', 'Spotkanie z druidem');
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Spotkanie z druidem' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.questionTitle');
    typeLines('question.text', '**Druid:** Czego szukasz\nw moim lesie?');
    expect(question()?.text).toBe('t5');
    expect(model.main.texts.texts.t5).toEqual({ pol: '**Druid:** Czego szukasz\nw moim lesie?' });
    type('question.answer.1', 'Miecze');
    expect(model.main.texts.texts.t3).toEqual({ pol: 'Miecze' });
    click(keyed('question.answer.1.icon'));
    click(keyed('question.icon.sword'));
    expect(question()?.answers[0]).toEqual({ text: 't3', icon: 'sword' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.questionAnswerIcon');
    click(keyed('question.answer.1.icon'));
    click(keyed('question.icon.none'));
    expect(question()?.answers[0]).toEqual({ text: 't3' });
    pickChoice('question.computer', 'opcja 2', form());
    expect(question()?.computerAnswer).toBe(2);
    expect(history.nextUndo?.name.key).toBe('rules.steps.questionComputerAnswer');
    // An emptied title keeps the words it had; an emptied text goes with its record.
    type('question.title', ' ');
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Spotkanie z druidem' });
    typeLines('question.text', '');
    expect([question()?.text, model.main.texts.texts.t5]).toEqual([undefined, undefined]);
  });

  it('adds answers up to the most a question offers and removes one, the rules waiting for it asked first', async () => {
    const { model, history, undoToasts } = await openQuestions();
    const answers = () => model.main.script.questions?.[0]?.answers.length;
    expect(keyed<HTMLButtonElement>('question.answer.1.remove').disabled).toBe(true);
    click(keyed('question.addAnswer'));
    expect(answers()).toBe(3);
    expect(document.activeElement).toBe(keyed('question.answer.3'));
    expect(history.nextUndo?.name.key).toBe('rules.steps.newQuestionAnswer');
    while ((answers() ?? 0) < MISSION_QUESTION_MAX_ANSWERS) click(keyed('question.addAnswer'));
    expect(keyed<HTMLButtonElement>('question.addAnswer').disabled).toBe(true);
    // Nothing waits for the answers past the third: each goes at once.
    for (let last = MISSION_QUESTION_MAX_ANSWERS; last > 3; last--)
      click(keyed(`question.answer.${last}.remove`));
    expect(answers()).toBe(3);
    expect(undoToasts.at(-1)).toBe('Usunięto opcję 4.');
    // The last line went, so the keyboard is on the cross of the line before it.
    expect(document.activeElement).toBe(keyed('question.answer.3.remove'));
    // Rule 5 waits for the second: the dialog asks, and the rule keeps the answer empty.
    click(keyed('question.answer.2.remove'));
    expect(answers()).toBe(3);
    click(buttonNamed('Usuń opcję'));
    expect(answers()).toBe(2);
    // Two answers are the fewest, so no cross takes the keyboard.
    expect(document.activeElement).toBe(keyed('question.addAnswer'));
    expect(
      rulesOf(model)
        .find((rule) => rule.id === 'r5')
        ?.conditions.at(-1),
    ).toEqual({
      kind: 'questionAnswered',
      question: 'q1',
      answer: null,
      seat: 0,
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.deleteQuestionAnswer');
  });
});
