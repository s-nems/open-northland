import {
  type AssetId,
  type ButtonIcon,
  type Language,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_QUESTION_MIN_ANSWERS,
  MISSION_QUESTIONS,
} from '@open-northland/data';
import type {
  Question,
  QuestionAnswer,
  QuestionId,
  ScriptDocument,
  TextId,
  TextsDocument,
} from '@open-northland/map-format';
import type { RecordChange } from '../../history/index.js';
import { freeId, freeIds, type IdRefusal, type ScopeDocuments } from '../../model/index.js';
import { writeRecord, writtenText } from '../../texts/records.js';
import { type QuestionField, textUses } from '../../texts/uses.js';
import { deleteFromScript } from './delete.js';
import { type RuleStep, ruleStep, type ScriptEdit, type TextScriptEdit } from './edit.js';
import { rewritten, ruleEdit } from './rules.js';
import { appended, type NewThing, named, type ThingRefusal } from './things.js';
import type { ScriptIndex } from './used-by.js';

const PREFIX = 'q';
const TEXT_PREFIX = 't';
const NONE: readonly never[] = [];
/** The condition that waits for a seat's answer to a question. */
const ANSWERED = 'questionAnswered';

/** The questions `script` lists. */
export const listedQuestions = (script: ScriptDocument): readonly Question[] => script.questions ?? NONE;

/** A new question and the texts it wrote, or why there is none. */
export type NewQuestion = NewThing<QuestionId> & Pick<TextScriptEdit, 'baseStrings' | 'records'>;

/** `row` with its fields in the order the format lists them, so an edit writes what a fresh one would. */
function inOrder(row: Question): Question {
  const { id, label, title, text, picture, answers, computerAnswer } = row;
  return {
    id,
    ...(label === undefined ? {} : { label }),
    title,
    ...(text === undefined ? {} : { text }),
    ...(picture === undefined ? {} : { picture }),
    answers: answers.map(({ text: words, icon }) => ({
      text: words,
      ...(icon === undefined ? {} : { icon }),
    })),
    ...(computerAnswer === undefined ? {} : { computerAnswer }),
  };
}

/** New texts of `texts` reading `typed` in `language`, under the next free ids in their order, and the
 *  records that write them; null once the text ids ran out. Throws for blank words, which no text of a
 *  question may read. */
function newTexts(
  texts: TextsDocument,
  language: Language,
  typed: readonly string[],
): { readonly ids: readonly TextId[]; readonly records: ReadonlyMap<TextId, RecordChange> } | null {
  if (typed.some((words) => words.trim() === ''))
    throw new RangeError('rules: a question reads no blank text');
  const ids = freeIds(TEXT_PREFIX, Object.keys(texts.texts), typed.length);
  if (ids === null) return null;
  const records = new Map<TextId, RecordChange>();
  for (const [at, id] of ids.entries())
    for (const [written, change] of writeRecord(texts, id, language, typed[at] ?? ''))
      records.set(written, change);
  return { ids, records };
}

/**
 * The script with a new question under the next free id, its title `title` and the words of each of its
 * `answers` in `language` written as new texts of `texts`, named `label`. Refused, every document as it
 * was, once the question or text ids ran out or the script holds as many questions as the format takes.
 * Throws for blank words, or for fewer or more answers than a question offers.
 */
export function addQuestion(
  script: ScriptDocument,
  texts: TextsDocument,
  language: Language,
  title: string,
  answers: readonly string[],
  label?: string,
): NewQuestion {
  if (answers.length < MISSION_QUESTION_MIN_ANSWERS || answers.length > MISSION_QUESTION_MAX_ANSWERS)
    throw new RangeError(
      `rules: a question offers ${MISSION_QUESTION_MIN_ANSWERS} to ${MISSION_QUESTION_MAX_ANSWERS} answers`,
    );
  const written = newTexts(texts, language, [title, ...answers]);
  const unwritten = { baseStrings: texts, records: new Map<TextId, RecordChange>() };
  const [titleId, ...answerIds] = written?.ids ?? [];
  if (written === null || titleId === undefined)
    return {
      ...ruleEdit(script, script, ruleStep('newQuestion')),
      ...unwritten,
      id: null,
      refused: 'noFreeId',
    };
  const made = putQuestion(
    script,
    named({ title: titleId, answers: answerIds.map((text) => ({ text })) }, label),
  );
  return { ...made, ...(made.id === null ? unwritten : { baseStrings: texts, records: written.records }) };
}

/** The script with a new question holding `fields` under the next free id; refused once the ids ran out
 *  or the script holds as many questions as the format takes. */
export function putQuestion(script: ScriptDocument, fields: Omit<Question, 'id'>): NewThing<QuestionId> {
  const questions = script.questions ?? [];
  const id = freeId(
    PREFIX,
    questions.map((row) => row.id),
  ) as QuestionId | null;
  const row = (free: QuestionId): Question => inOrder({ id: free, ...fields });
  const put = (rows: Question[]): ScriptDocument => ({ ...script, questions: rows });
  return appended(script, questions, MISSION_QUESTIONS, id, row, put, 'newQuestion');
}

/** A setting of a question, each its own undo step: the text of its title, the longer text under it (null
 *  for none), the picture beside them, one of the map's picture files (null for none), the text and the
 *  picture (null for none) of answer `answer`, counted from 1, and the answer a computer seat picks (null
 *  for none, which leaves the question open). */
export type QuestionSetting =
  | { readonly setting: 'title'; readonly value: TextId }
  | { readonly setting: 'text'; readonly value: TextId | null }
  | { readonly setting: 'picture'; readonly value: AssetId | null }
  | { readonly setting: 'answerText'; readonly answer: number; readonly value: TextId }
  | { readonly setting: 'answerIcon'; readonly answer: number; readonly value: ButtonIcon | null }
  | { readonly setting: 'computerAnswer'; readonly value: number | null };

const SETTING_STEPS = {
  title: 'questionTitle',
  text: 'questionText',
  picture: 'questionPicture',
  answerText: 'questionAnswerText',
  answerIcon: 'questionAnswerIcon',
  computerAnswer: 'questionComputerAnswer',
} as const satisfies Record<QuestionSetting['setting'], RuleStep>;

/** `answers` with answer `answer`, counted from 1, as `change` leaves it. */
function withAnswer(
  answers: readonly QuestionAnswer[],
  answer: number,
  change: (held: QuestionAnswer) => QuestionAnswer,
): QuestionAnswer[] {
  return answers.map((held, at) => (at === answer - 1 ? change(held) : held));
}

/** `row` with `change` applied. */
function changedRow(row: Question, change: QuestionSetting): Question {
  switch (change.setting) {
    case 'title':
      return { ...row, title: change.value };
    case 'text': {
      const { text: _, ...plain } = row;
      return change.value === null ? plain : { ...plain, text: change.value };
    }
    case 'picture': {
      const { picture: _, ...plain } = row;
      return change.value === null ? plain : { ...plain, picture: change.value };
    }
    case 'answerText':
      return {
        ...row,
        answers: withAnswer(row.answers, change.answer, (held) => ({ ...held, text: change.value })),
      };
    case 'answerIcon': {
      const icon = change.value;
      const answers = withAnswer(row.answers, change.answer, ({ icon: _, ...plain }) =>
        icon === null ? plain : { ...plain, icon },
      );
      return { ...row, answers };
    }
    case 'computerAnswer': {
      const { computerAnswer: _, ...plain } = row;
      return change.value === null ? plain : { ...plain, computerAnswer: change.value };
    }
  }
}

/** Whether `row` holds what `change` sets. */
function holds(row: Question, change: QuestionSetting): boolean {
  switch (change.setting) {
    case 'title':
      return row.title === change.value;
    case 'text':
      return (row.text ?? null) === change.value;
    case 'picture':
      return (row.picture ?? null) === change.value;
    case 'answerText':
      return row.answers[change.answer - 1]?.text === change.value;
    case 'answerIcon':
      return (row.answers[change.answer - 1]?.icon ?? null) === change.value;
    case 'computerAnswer':
      return (row.computerAnswer ?? null) === change.value;
  }
}

/** Question `id` of `script`; throws for one the script lacks. */
function questionOf(script: ScriptDocument, id: QuestionId): Question {
  const row = script.questions?.find((each) => each.id === id);
  if (row === undefined) throw new Error(`rules: the script has no question ${id}`);
  return row;
}

/** `script` with question `id` as `change` leaves it; the same script for a change it holds already. */
function withQuestion(
  script: ScriptDocument,
  id: QuestionId,
  change: (row: Question) => Question,
  step: RuleStep,
): ScriptEdit {
  questionOf(script, id);
  const rows = script.questions ?? [];
  const next = rewritten(rows, (row) => {
    const changed = row.id === id ? change(row) : row;
    return changed === row ? row : inOrder(changed);
  });
  return ruleEdit(script, next === rows ? script : { ...script, questions: next }, ruleStep(step));
}

/** Whether `answer`, counted from 1, is one of the `count` answers of a question. */
const offered = (answer: number, count: number): boolean =>
  Number.isInteger(answer) && answer >= 1 && answer <= count;

/**
 * The script with setting `change` of question `id`; no step where the question holds it already. Throws for
 * an answer the question does not offer.
 */
export function setQuestion(script: ScriptDocument, id: QuestionId, change: QuestionSetting): ScriptEdit {
  const count = questionOf(script, id).answers.length;
  const answer =
    change.setting === 'answerText' || change.setting === 'answerIcon'
      ? change.answer
      : change.setting === 'computerAnswer'
        ? change.value
        : null;
  if (answer !== null && !offered(answer, count))
    throw new RangeError(`rules: question ${id} offers answers 1 to ${count}`);
  const apply = (row: Question): Question => (holds(row, change) ? row : changedRow(row, change));
  return withQuestion(script, id, apply, SETTING_STEPS[change.setting]);
}

/** A question's text written, and why it was not. */
export type QuestionTextEdit = TextScriptEdit & { readonly refused: IdRefusal | null };

const TEXT_STEPS = {
  title: 'questionTitle',
  text: 'questionText',
  answer: 'questionAnswerText',
} as const satisfies Record<QuestionField['field'], RuleStep>;

/** The text `field` of `row` names, if any. */
function heldText(row: Question, field: QuestionField): TextId | undefined {
  switch (field.field) {
    case 'title':
      return row.title;
    case 'text':
      return row.text;
    case 'answer': {
      const answer = row.answers[field.answer - 1];
      if (answer === undefined)
        throw new RangeError(`rules: question ${row.id} has no answer ${field.answer}`);
      return answer.text;
    }
  }
}

/**
 * Question `id` of `scope` reading `typed` in `language` as its title, the longer text under it or the
 * words of one of its answers. A text the question names is written over in that language; a longer text
 * it lacks is a new text. An emptied title or answer keeps the words it held, as each always has some;
 * an emptied longer text goes, and its record with it where nothing else names it. Refused, the documents
 * as they were, once the text ids ran out.
 */
export function writeQuestionText(
  { script, texts, briefing }: ScopeDocuments,
  id: QuestionId,
  field: QuestionField,
  language: Language,
  typed: string,
): QuestionTextEdit {
  const step = TEXT_STEPS[field.field];
  const held = heldText(questionOf(script, id), field);
  const unchanged = (refused: IdRefusal | null): QuestionTextEdit => ({
    ...ruleEdit(script, script, ruleStep(step)),
    baseStrings: texts,
    records: new Map(),
    refused,
  });
  const written = writtenText(texts, held, language, typed);
  if (written.refused !== null) return unchanged(written.refused);
  const words = written.id;
  if (words === undefined && field.field !== 'text') return unchanged(null);
  const edit = setQuestion(script, id, textSetting(field, words));
  const records = new Map(written.records);
  if (held !== undefined && words === undefined)
    dropUnused(records, { script: edit.script, texts, briefing }, [held]);
  return { ...edit, baseStrings: texts, records, refused: null };
}

/** The setting that makes `field` of a question name text `words`; none takes only the longer text off. */
function textSetting(field: QuestionField, words: TextId | undefined): QuestionSetting {
  if (field.field === 'text') return { setting: 'text', value: words ?? null };
  if (words === undefined) throw new Error('rules: a question keeps its title and the words of its answers');
  return field.field === 'title'
    ? { setting: 'title', value: words }
    : { setting: 'answerText', answer: field.answer, value: words };
}

/** Records `records` gains: the removal of each text of `gone` that `scope` no longer names. */
function dropUnused(
  records: Map<TextId, RecordChange>,
  scope: ScopeDocuments,
  gone: readonly (TextId | undefined)[],
): void {
  const uses = textUses(scope);
  for (const text of gone) {
    const words = text === undefined ? undefined : scope.texts.texts[text];
    if (text !== undefined && words !== undefined && !uses.has(text))
      records.set(text, { before: words, after: undefined });
  }
}

/** A new answer to a question, counted from 1, and the text it wrote, or why there is none. */
export type NewQuestionAnswer = TextScriptEdit & {
  readonly answer: number | null;
  readonly refused: ThingRefusal | null;
};

/**
 * Question `id` of `script` with a new last answer reading `words` in `language`, a new text of `texts`.
 * Refused, every document as it was, once the question offers as many answers as a question takes or the
 * text ids ran out. Throws for blank words.
 */
export function addQuestionAnswer(
  script: ScriptDocument,
  texts: TextsDocument,
  language: Language,
  id: QuestionId,
  words: string,
): NewQuestionAnswer {
  const { answers } = questionOf(script, id);
  const refused = (why: ThingRefusal): NewQuestionAnswer => ({
    ...ruleEdit(script, script, ruleStep('newQuestionAnswer')),
    baseStrings: texts,
    records: new Map(),
    answer: null,
    refused: why,
  });
  if (answers.length >= MISSION_QUESTION_MAX_ANSWERS) return refused('listFull');
  const written = newTexts(texts, language, [words]);
  const [text] = written?.ids ?? [];
  if (written === null || text === undefined) return refused('noFreeId');
  const edit = withQuestion(
    script,
    id,
    (row) => ({ ...row, answers: [...row.answers, { text }] }),
    'newQuestionAnswer',
  );
  return { ...edit, baseStrings: texts, records: written.records, answer: answers.length + 1, refused: null };
}

/**
 * Question `id` of `scope` without answer `answer`, counted from 1. The answers after it move up one place,
 * and every `questionAnswered` of the question follows its answer there; one that waited for the answer that
 * goes holds its answer empty, which the game refuses until the author fills it. The answer a computer
 * seat picks moves alike, or goes with the answer. The answer's text goes where nothing else names it.
 * Throws for an answer the question does not offer, or for a question that offers the fewest answers already.
 */
export function deleteQuestionAnswer(scope: ScopeDocuments, id: QuestionId, answer: number): TextScriptEdit {
  const { script } = scope;
  const row = questionOf(script, id);
  if (!offered(answer, row.answers.length))
    throw new RangeError(`rules: question ${id} offers answers 1 to ${row.answers.length}`);
  if (row.answers.length <= MISSION_QUESTION_MIN_ANSWERS)
    throw new RangeError(`rules: a question offers at least ${MISSION_QUESTION_MIN_ANSWERS} answers`);
  const moved = (held: number): number | null => (held === answer ? null : held > answer ? held - 1 : held);
  const edit = withQuestion(
    script,
    id,
    ({ computerAnswer, ...rest }) => {
      const picks = computerAnswer === undefined ? null : moved(computerAnswer);
      const answers = rest.answers.filter((_, at) => at !== answer - 1);
      return { ...rest, answers, ...(picks === null ? {} : { computerAnswer: picks }) };
    },
    'deleteQuestionAnswer',
  );
  const next = withPickedAnswers(edit.script, id, moved);
  const records = new Map<TextId, RecordChange>();
  dropUnused(records, { ...scope, script: next }, [row.answers[answer - 1]?.text]);
  return { ...edit, script: next, baseStrings: scope.texts, records };
}

/** `script` with the answer of every `questionAnswered` of question `id` as `moved` answers for it. */
function withPickedAnswers(
  script: ScriptDocument,
  id: QuestionId,
  moved: (answer: number) => number | null,
): ScriptDocument {
  const folders = rewritten(script.folders, (folder) => {
    const rules = rewritten(folder.rules, (rule) => {
      const conditions = rewritten(rule.conditions, (line) => {
        if (line.kind !== ANSWERED || line.question !== id || line.answer === null) return line;
        const answer = moved(line.answer);
        return answer === line.answer ? line : { ...line, answer };
      });
      return conditions === rule.conditions ? rule : { ...rule, conditions };
    });
    return rules === folder.rules ? folder : { ...folder, rules };
  });
  return folders === script.folders ? script : { ...script, folders };
}

/** The answers of question `id`, counted from 1, a `questionAnswered` of some rule waits for. */
export function pickedAnswers(index: ScriptIndex, id: QuestionId): ReadonlySet<number> {
  const answers = new Set<number>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line' || use.kind !== ANSWERED) continue;
    const line = index.rule(use.rule)?.rule.conditions[use.index];
    if (line?.kind === ANSWERED && line.answer !== null) answers.add(line.answer);
  }
  return answers;
}

/** The script of `scope` without question `id`, every field that names it emptied (`deleteFromScript`),
 *  and its title, longer text and answers' words where nothing else names them. */
export function deleteQuestion(scope: ScopeDocuments, id: QuestionId): TextScriptEdit {
  const row = scope.script.questions?.find((each) => each.id === id);
  const edit = deleteFromScript(scope.script, id);
  const records = new Map<TextId, RecordChange>();
  const texts = row === undefined ? [] : [row.title, row.text, ...row.answers.map((answer) => answer.text)];
  dropUnused(records, { ...scope, script: edit.script }, texts);
  return { ...edit, baseStrings: scope.texts, records };
}
