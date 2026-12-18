import {
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_QUESTION_MIN_ANSWERS,
  MISSION_QUESTIONS,
} from '@open-northland/data';
import type { QuestionId, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addQuestion,
  addQuestionAnswer,
  deleteQuestion,
  deleteQuestionAnswer,
  pickedAnswers,
  setQuestion,
  writeQuestionText,
} from '../../../src/rules/script/questions.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { questionLines } from '../../../src/rules/script/thing-lines.js';
import { setThingLabel } from '../../../src/rules/script/things.js';
import { scriptIndex } from '../../../src/rules/script/used-by.js';
import { goalSentence } from '../../../src/rules/sentences/line.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { textUses } from '../../../src/texts/uses.js';
import { openedFixture } from '../../fixtures/map.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';
import { testContext } from '../../support/rule-vocabulary.js';

const strings = () => openedFixture().map.main.texts;
const briefing = () => openedFixture().map.main.briefing;

/** The fixture with question q1 titled „Druid” (t2) offering „Miecze” (t3), „Łuki” (t4) and „Włócznie”
 *  (t5), a computer seat picking the third; rule r2 asks it of seat 0, r3 waits for its second answer
 *  and r4 for its third. */
function withQuestion(): { readonly script: ScriptDocument; readonly texts: TextsDocument } {
  const base = strings();
  const words = { t2: { pol: 'Druid' }, t3: { pol: 'Miecze' }, t4: { pol: 'Łuki' }, t5: { pol: 'Włócznie' } };
  const texts = { ...base, texts: { ...base.texts, ...words } };
  let script: ScriptDocument = {
    ...rulesScript(),
    questions: [
      {
        id: 'q1',
        title: 't2',
        answers: [{ text: 't3', icon: 'sword' }, { text: 't4' }, { text: 't5', icon: 'spear' }],
        computerAnswer: 3,
      },
    ],
  };
  script = withRule(script, 'r2', (rule) => ({
    ...rule,
    actions: [...rule.actions, { kind: 'askQuestion', question: 'q1', seat: 0 }],
  }));
  for (const [rule, answer] of [
    ['r3', 2],
    ['r4', 3],
  ] as const)
    script = withRule(script, rule, (held) => ({
      ...held,
      conditions: [{ kind: 'questionAnswered', question: 'q1', answer, seat: 0 }],
    }));
  return { script, texts };
}

const scopeOf = ({ script, texts }: ReturnType<typeof withQuestion>) => ({
  script,
  texts,
  briefing: briefing(),
});

describe('the questions of the script', () => {
  it('adds a question under the next free id with its title and answers as new texts, and refuses past the last', () => {
    const made = addQuestion(rulesScript(), strings(), 'pol', ' Druid ', ['Miecze', 'Łuki'], 'Spotkanie');
    expect(made).toMatchObject({ id: 'q1', refused: null });
    expect(made.script.questions).toEqual([
      { id: 'q1', label: 'Spotkanie', title: 't2', answers: [{ text: 't3' }, { text: 't4' }] },
    ]);
    expect([...made.records.entries()]).toEqual([
      ['t2', { before: undefined, after: { pol: 'Druid' } }],
      ['t3', { before: undefined, after: { pol: 'Miecze' } }],
      ['t4', { before: undefined, after: { pol: 'Łuki' } }],
    ]);
    expect(made.step.key).toBe('rules.steps.newQuestion');
    expect(canonicalScript(made.script)).toStrictEqual(made.script);
    expect(setThingLabel(made.script, 'q1', 'Rada').script.questions?.[0]?.label).toBe('Rada');
    expect(() => addQuestion(rulesScript(), strings(), 'pol', 'Druid', ['Miecze', ' '])).toThrow(RangeError);
    const one = Array.from({ length: MISSION_QUESTION_MIN_ANSWERS - 1 }, () => 'Miecze');
    expect(() => addQuestion(rulesScript(), strings(), 'pol', 'Druid', one)).toThrow(RangeError);

    const full: ScriptDocument = {
      ...rulesScript(),
      questions: Array.from({ length: MISSION_QUESTIONS }, (_, n) => ({
        id: `q${n + 1}` as QuestionId,
        title: 't1',
        answers: [{ text: 't1' }, { text: 't1' }],
      })),
    };
    const refused = addQuestion(full, strings(), 'pol', 'Jeszcze', ['Tak', 'Nie']);
    expect(refused).toMatchObject({ id: null, refused: 'listFull' });
    expect(refused.script).toBe(full);
    expect(refused.records.size).toBe(0);
  });

  it("sets an answer's picture and the answer a computer picks, each its own step", () => {
    const { script } = withQuestion();
    const bare = setQuestion(script, 'q1', { setting: 'answerIcon', answer: 1, value: null });
    expect(bare.script.questions?.[0]?.answers[0]).toEqual({ text: 't3' });
    expect(bare.step.key).toBe('rules.steps.questionAnswerIcon');
    const bow = setQuestion(bare.script, 'q1', { setting: 'answerIcon', answer: 2, value: 'bow' });
    expect(bow.script.questions?.[0]?.answers[1]).toEqual({ text: 't4', icon: 'bow' });
    const open = setQuestion(bow.script, 'q1', { setting: 'computerAnswer', value: null });
    expect(open.script.questions?.[0]).not.toHaveProperty('computerAnswer');
    expect(open.step.key).toBe('rules.steps.questionComputerAnswer');
    expect(canonicalScript(open.script)).toStrictEqual(open.script);
    expect(setQuestion(open.script, 'q1', { setting: 'computerAnswer', value: null }).script).toBe(
      open.script,
    );
    expect(() => setQuestion(script, 'q1', { setting: 'computerAnswer', value: 4 })).toThrow(RangeError);
    expect(() => setQuestion(script, 'q1', { setting: 'answerIcon', answer: 0, value: 'bow' })).toThrow(
      RangeError,
    );
    expect(() => setQuestion(script, 'q9', { setting: 'title', value: 't1' })).toThrow('no question q9');
  });

  it('shows a picture beside the words and takes it off, each its own step', () => {
    const { script } = withQuestion();
    const portrait = '0123456789abcdef';
    const pictured = setQuestion(script, 'q1', { setting: 'picture', value: portrait });
    expect(pictured.script.questions?.[0]?.picture).toBe(portrait);
    expect(pictured.step.key).toBe('rules.steps.questionPicture');
    expect(canonicalScript(pictured.script)).toStrictEqual(pictured.script);
    expect(setQuestion(pictured.script, 'q1', { setting: 'picture', value: portrait }).script).toBe(
      pictured.script,
    );
    const bare = setQuestion(pictured.script, 'q1', { setting: 'picture', value: null });
    expect(bare.script.questions?.[0]).not.toHaveProperty('picture');
  });

  it('writes the title and an answer over their own texts and keeps them when emptied', () => {
    const scope = scopeOf(withQuestion());
    const title = writeQuestionText(scope, 'q1', { field: 'title' }, 'pol', 'Stary druid');
    expect(title.script).toBe(scope.script);
    expect(title.records.get('t2')).toEqual({ before: { pol: 'Druid' }, after: { pol: 'Stary druid' } });
    expect(title.step.key).toBe('rules.steps.questionTitle');
    const answer = writeQuestionText(scope, 'q1', { field: 'answer', answer: 2 }, 'pol', 'Łucznicy');
    expect(answer.records.get('t4')).toEqual({ before: { pol: 'Łuki' }, after: { pol: 'Łucznicy' } });
    expect(answer.step.key).toBe('rules.steps.questionAnswerText');
    for (const field of [{ field: 'title' }, { field: 'answer', answer: 1 }] as const) {
      const emptied = writeQuestionText(scope, 'q1', field, 'pol', '  ');
      expect([emptied.script, emptied.records.size]).toEqual([scope.script, 0]);
    }
    expect(() => writeQuestionText(scope, 'q1', { field: 'answer', answer: 4 }, 'pol', 'Nic')).toThrow(
      RangeError,
    );
  });

  it('gives the longer text a new text of its own, and an emptied one goes with its record', () => {
    const scope = scopeOf(withQuestion());
    const written = writeQuestionText(scope, 'q1', { field: 'text' }, 'pol', 'Czego szukasz?');
    expect(written.script.questions?.[0]?.text).toBe('t6');
    expect(written.records.get('t6')).toEqual({ before: undefined, after: { pol: 'Czego szukasz?' } });
    expect(written.step.key).toBe('rules.steps.questionText');
    expect(canonicalScript(written.script)).toStrictEqual(written.script);

    const texts = { ...scope.texts, texts: { ...scope.texts.texts, t6: { pol: 'Czego szukasz?' } } };
    const gone = writeQuestionText(
      { ...scope, script: written.script, texts },
      'q1',
      { field: 'text' },
      'pol',
      '',
    );
    expect(gone.script.questions?.[0]).not.toHaveProperty('text');
    expect(gone.records.get('t6')).toEqual({ before: { pol: 'Czego szukasz?' }, after: undefined });
  });

  it('counts the title, the longer text and the answers among the uses of the map texts', () => {
    const scope = scopeOf(withQuestion());
    const uses = textUses(scope);
    expect(uses.get('t2')).toEqual([{ kind: 'question', question: 'q1', field: 'title' }]);
    expect(uses.get('t4')).toEqual([{ kind: 'question', question: 'q1', field: 'answer', answer: 2 }]);
  });

  it('adds answers up to the most a question offers, each a new text', () => {
    const { script, texts } = withQuestion();
    const added = addQuestionAnswer(script, texts, 'pol', 'q1', 'Topory');
    expect(added).toMatchObject({ answer: 4, refused: null });
    expect(added.script.questions?.[0]?.answers.at(-1)).toEqual({ text: 't6' });
    expect(added.records.get('t6')).toEqual({ before: undefined, after: { pol: 'Topory' } });
    expect(added.step.key).toBe('rules.steps.newQuestionAnswer');
    let full = added;
    while ((full.script.questions?.[0]?.answers.length ?? 0) < MISSION_QUESTION_MAX_ANSWERS)
      full = addQuestionAnswer(full.script, full.baseStrings, 'pol', 'q1', 'Maczugi');
    const refused = addQuestionAnswer(full.script, full.baseStrings, 'pol', 'q1', 'Młoty');
    expect(refused).toMatchObject({ answer: null, refused: 'listFull' });
    expect(refused.script).toBe(full.script);
  });

  it('removes an answer: the later ones and the rules waiting for them move up, its own lines and pick empty', () => {
    const scope = scopeOf(withQuestion());
    const second = deleteQuestionAnswer(scope, 'q1', 2);
    expect(second.script.questions?.[0]).toEqual({
      id: 'q1',
      title: 't2',
      answers: [
        { text: 't3', icon: 'sword' },
        { text: 't5', icon: 'spear' },
      ],
      computerAnswer: 2,
    });
    expect(ruleOf(second.script, 'r3').conditions).toEqual([
      { kind: 'questionAnswered', question: 'q1', answer: null, seat: 0 },
    ]);
    expect(ruleOf(second.script, 'r4').conditions).toEqual([
      { kind: 'questionAnswered', question: 'q1', answer: 2, seat: 0 },
    ]);
    expect([...second.records.keys()]).toEqual(['t4']);
    expect(second.step.key).toBe('rules.steps.deleteQuestionAnswer');
    expect(canonicalScript(second.script)).toStrictEqual(second.script);

    const third = deleteQuestionAnswer(scope, 'q1', 3);
    expect(third.script.questions?.[0]).not.toHaveProperty('computerAnswer');
    expect(ruleOf(third.script, 'r4').conditions[0]).toMatchObject({ answer: null });
    expect(() => deleteQuestionAnswer({ ...scope, script: second.script }, 'q1', 1)).toThrow(RangeError);
  });

  it('lists the lines that ask it and the answers rules wait for', () => {
    const { script } = withQuestion();
    const index = scriptIndex({ script });
    expect([...(questionLines(index, 'q1').get('asks') ?? [])].map((line) => line.rule)).toEqual(['r2']);
    expect([...(questionLines(index, 'q1').get('answered') ?? [])].map((line) => line.rule)).toEqual([
      'r3',
      'r4',
    ]);
    expect([...pickedAnswers(index, 'q1')]).toEqual([2, 3]);
  });

  it('reads the answer a condition waits for by its words', () => {
    const line = { kind: 'questionAnswered', question: 'q1', answer: 1, seat: 2 } as const;
    const read = (answer: number) => sentenceText(goalSentence({ ...line, answer }, testContext()));
    expect(read(1)).toBe('questionAnswered question="Druid" answer="Swords" seat=2 (red)');
    // An answer without words in the shown language reads as its number.
    expect(read(2)).toBe('questionAnswered question="Druid" answer=2 seat=2 (red)');
  });

  it('deletes a question, empties every line that names it, and takes its texts nothing else names', () => {
    const { script, texts } = withQuestion();
    // The opening rule's info line names the title too, so the title stays.
    const shared = withRule(script, 'r1', (rule) => ({
      ...rule,
      actions: [...rule.actions, { kind: 'showInfoText', seat: 0, infoLine: 0, text: 't2' } as const],
    }));
    const edit = deleteQuestion({ script: shared, texts, briefing: briefing() }, 'q1');
    expect('questions' in edit.script).toBe(false);
    expect(ruleOf(edit.script, 'r2').actions.at(-1)).toEqual({
      kind: 'askQuestion',
      question: null,
      seat: 0,
    });
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([
      { kind: 'questionAnswered', question: null, answer: 2, seat: 0 },
    ]);
    expect(edit.step.key).toBe('rules.steps.deleteQuestion');
    expect([...edit.records.keys()]).toEqual(['t3', 't4', 't5']);
  });
});
