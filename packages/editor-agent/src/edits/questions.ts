import {
  type AssetId,
  BUTTON_ICONS,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_QUESTION_MIN_ANSWERS,
} from '@open-northland/data';
import { putQuestion, type QuestionSetting, setQuestion } from '@open-northland/editor/rules';
import type { Question, QuestionAnswer, QuestionId, ScriptDocument } from '@open-northland/map-format';
import { z } from 'zod';
import { questionText } from '../reads/thing-rows.js';
import type { Batch } from './batch.js';
import { unknownKeys } from './envelope.js';
import { fileProblem } from './files.js';
import type { OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  recordPatched,
  recordThing,
  roomProblem,
  TEXT_ID,
  textOf,
  thingHandler,
  valuePath,
} from './things.js';

const TYPE = 'question';
const TITLE = 'title';
const TEXT = 'text';
const PICTURE = 'picture';
const ANSWERS = 'answers';
const ICON = 'icon';
const COMPUTER_ANSWER = 'computerAnswer';
const KEYS = [LABEL, TITLE, TEXT, PICTURE, ANSWERS, COMPUTER_ANSWER];
const ANSWER_KEYS = [TEXT, ICON];
const ANSWERS_TEXT = `${MISSION_QUESTION_MIN_ANSWERS}..${MISSION_QUESTION_MAX_ANSWERS} answers, each {"text": ${TEXT_ID}, "icon"?: one of ${BUTTON_ICONS.join(', ')}}`;
const COMPUTER_TEXT = 'the answer a computer seat picks, counted from 1 up to the number of answers';
const PICTURE_TEXT = 'the asset id of a picture file of the map';

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** The answers `value` writes, checked: undefined where it writes none. */
function answersOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
): { readonly answers: readonly QuestionAnswer[] | undefined; readonly problems: readonly Problem[] } {
  const written = value[ANSWERS];
  const at = [...path, ANSWERS];
  if (written === undefined) return { answers: undefined, problems: [] };
  if (
    !Array.isArray(written) ||
    written.length < MISSION_QUESTION_MIN_ANSWERS ||
    written.length > MISSION_QUESTION_MAX_ANSWERS
  )
    return {
      answers: undefined,
      problems: [problem(at, 'invalidValue', `got ${sent(written)}. ${ANSWERS} takes ${ANSWERS_TEXT}.`)],
    };
  const problems: Problem[] = [];
  const answers: QuestionAnswer[] = [];
  for (const [index, entry] of written.entries()) {
    const place = [...at, index];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      problems.push(problem(place, 'invalidValue', `got ${sent(entry)}. An answer is {"text": ${TEXT_ID}}.`));
      continue;
    }
    const answer: Readonly<Record<string, unknown>> = entry;
    problems.push(...unknownKeys(answer, ANSWER_KEYS, place));
    const text = textOf(answer, TEXT, place, batch, false);
    problems.push(...text.problems);
    if (answer[TEXT] === undefined)
      problems.push(problem(place, 'missingField', `An answer needs its words: "${TEXT}": ${TEXT_ID}.`));
    const icon = answer[ICON] ?? undefined;
    const picture = z.enum(BUTTON_ICONS).optional().safeParse(icon);
    if (!picture.success)
      problems.push(
        problem(
          [...place, ICON],
          'invalidValue',
          `got ${sent(icon)}. ${ICON} takes one of ${BUTTON_ICONS.join(', ')}; null for none.`,
        ),
      );
    if (text.text === undefined || text.text === null || !picture.success) continue;
    answers.push({ text: text.text, ...(picture.data === undefined ? {} : { icon: picture.data }) });
  }
  return { answers: problems.length === 0 ? answers : undefined, problems };
}

/** The picture `value` writes, checked against the map's picture files: undefined where it writes none,
 *  null for none on a patch. */
function pictureOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
  patching: boolean,
): { readonly picture: AssetId | null | undefined; readonly problems: readonly Problem[] } {
  const written = value[PICTURE];
  const at = [...path, PICTURE];
  if (written === undefined) return { picture: undefined, problems: [] };
  if (written === null && patching) return { picture: null, problems: [] };
  if (typeof written !== 'string') {
    const none = patching ? '; null for none' : '';
    return {
      picture: undefined,
      problems: [
        problem(at, 'invalidValue', `got ${sent(written)}. ${PICTURE} takes ${PICTURE_TEXT}${none}.`),
      ],
    };
  }
  const unknown = fileProblem(written, 'picture', at, batch);
  return unknown === null ? { picture: written, problems: [] } : { picture: undefined, problems: [unknown] };
}

/** The answer a computer seat picks as `value` writes it, checked against `count` answers where that is
 *  known: undefined where it writes none, null for none on a patch. */
function computerAnswerOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  count: number | undefined,
  patching: boolean,
): { readonly answer: number | null | undefined; readonly problems: readonly Problem[] } {
  const written = value[COMPUTER_ANSWER];
  if (written === undefined) return { answer: undefined, problems: [] };
  if (written === null && patching) return { answer: null, problems: [] };
  const most = count ?? MISSION_QUESTION_MAX_ANSWERS;
  const parsed = z.number().int().min(1).max(most).safeParse(written);
  if (parsed.success) return { answer: parsed.data, problems: [] };
  const none = patching ? '; null for none' : '';
  const message = `got ${sent(written)}. ${COMPUTER_ANSWER} takes ${COMPUTER_TEXT}, 1..${most}${none}.`;
  return { answer: undefined, problems: [problem([...path, COMPUTER_ANSWER], 'invalidValue', message)] };
}

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = keyProblems(value, KEYS, { key: 'id', noun: TYPE }, path);
    const label = labelOf(value, path, false);
    if (!label.ok) problems.push(...label.problems);
    const title = textOf(value, TITLE, path, batch, false);
    const text = textOf(value, TEXT, path, batch, false);
    const picture = pictureOf(value, path, batch, false);
    const answers = answersOf(value, path, batch);
    const computer = computerAnswerOf(value, path, answers.answers?.length, false);
    problems.push(
      ...title.problems,
      ...text.problems,
      ...picture.problems,
      ...answers.problems,
      ...computer.problems,
    );
    if (value[TITLE] === undefined)
      problems.push(problem(path, 'missingField', `A ${TYPE} needs its title: "${TITLE}": ${TEXT_ID}.`));
    if (value[ANSWERS] === undefined)
      problems.push(
        problem(path, 'missingField', `A ${TYPE} needs its answers: "${ANSWERS}": ${ANSWERS_TEXT}.`),
      );
    const room = roomProblem(batch, TYPE, op.index);
    if (room !== null) problems.push(room);
    const heading = title.text;
    const offered = answers.answers;
    if (
      problems.length > 0 ||
      !label.ok ||
      heading === undefined ||
      heading === null ||
      offered === undefined
    )
      return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        const fields = {
          title: heading,
          ...(text.text === undefined || text.text === null ? {} : { text: text.text }),
          ...(picture.picture === undefined || picture.picture === null ? {} : { picture: picture.picture }),
          answers: [...offered],
          ...(computer.answer === undefined || computer.answer === null
            ? {}
            : { computerAnswer: computer.answer }),
        };
        const edit = putQuestion(draft.script, fields);
        if (edit.id !== id) throw new Error(`apply_edits: question ${id} came out as ${edit.id}`);
        draft.script = edit.script;
        recordThing(draft, edit.parts, { type: TYPE, id, change: 'created' });
      },
    };
  },
};

/** `script` with the answers of question `id` replaced by `answers`, the script itself where it offers
 *  the same; the answer a computer seat picks stays for the settings after to set. */
function withAnswers(
  script: ScriptDocument,
  id: QuestionId,
  answers: readonly QuestionAnswer[],
): ScriptDocument {
  const held = script.questions ?? [];
  if (held.some((row) => row.id === id && sameAnswers(row.answers, answers))) return script;
  const questions = held.map((row): Question => (row.id === id ? { ...row, answers: [...answers] } : row));
  return { ...script, questions };
}

const sameAnswers = (a: readonly QuestionAnswer[], b: readonly QuestionAnswer[]): boolean =>
  a.length === b.length && a.every((row, at) => row.text === b[at]?.text && row.icon === b[at]?.icon);

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const problems = keyProblems(op.value, KEYS, { key: 'id', noun: TYPE }, path);
    const label = labelOf(op.value, path, true);
    if (!label.ok) problems.push(...label.problems);
    const title = textOf(op.value, TITLE, path, batch, false);
    const text = textOf(op.value, TEXT, path, batch, true);
    const picture = pictureOf(op.value, path, batch, true);
    const answers = answersOf(op.value, path, batch);
    const stored = batch.documents.script.questions?.find((row) => row.id === id);
    const count = answers.answers?.length ?? stored?.answers.length;
    const computer = computerAnswerOf(op.value, path, count, true);
    problems.push(
      ...title.problems,
      ...text.problems,
      ...picture.problems,
      ...answers.problems,
      ...computer.problems,
    );
    const kept = computer.answer === undefined ? stored?.computerAnswer : undefined;
    if (kept !== undefined && count !== undefined && kept > count) {
      const message = `${id}'s computer seat picks answer ${kept}, past the ${count} answers written: patch ${COMPUTER_ANSWER} too, or null for none.`;
      problems.push(problem([...path, ANSWERS], 'invalidValue', message));
    }
    const changes: QuestionSetting[] = [
      ...(title.text === undefined || title.text === null
        ? []
        : [{ setting: 'title', value: title.text } as const]),
      ...(text.text === undefined ? [] : [{ setting: 'text', value: text.text } as const]),
      ...(picture.picture === undefined ? [] : [{ setting: 'picture', value: picture.picture } as const]),
      ...(computer.answer === undefined
        ? []
        : [{ setting: 'computerAnswer', value: computer.answer } as const]),
    ];
    const replaced = answers.answers;
    if (
      label.ok &&
      !label.write.written &&
      changes.length === 0 &&
      replaced === undefined &&
      problems.length === 0
    )
      problems.push(problem(path, 'missingField', `A patch of a ${TYPE} writes ${KEYS.join(', ')}.`));
    if (problems.length > 0 || !label.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        const before = draft.script;
        // A thing of the question type has a question id.
        const question = id as QuestionId;
        const answered = replaced === undefined ? before : withAnswers(before, question, replaced);
        draft.script = changes.reduce(
          (script, change) => setQuestion(script, question, change).script,
          answered,
        );
        recordPatched(draft, before, TYPE, id);
      },
    };
  },
};

/** What a question holds beside its id, as a create or a patch writes it. */
const held = ({ id: _, ...question }: Question) => question;

/** Questions: made past the largest id with a title and answers of texts, patched, deleted. */
export const QUESTION_HANDLER = thingHandler({
  type: TYPE,
  target: TYPE,
  ids: { prefix: 'q' },
  // A row of the question type is a question.
  view: (row) => held(row as Question),
  describe: (row) => questionText(row as Question),
  create,
  patch,
});
