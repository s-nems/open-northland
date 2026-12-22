import { localizedMapText } from '@open-northland/content/map/strings';
import {
  type ButtonIcon,
  type Language,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_QUESTION_MIN_ANSWERS,
  type SubMapId,
} from '@open-northland/data';
import {
  type LabelRefusal,
  pickedAnswers,
  QUESTION_ROLES,
  type QuestionSetting,
  questionLines,
  rulesNaming,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import type { QuestionField } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import {
  idNumber,
  MAX_TEXT_CHARS,
  type Question,
  type QuestionId,
  type RuleId,
  type TextId,
  type TextsDocument,
} from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { createNote, type Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { RuleReading } from '../../../reading/reading.js';
import type { PageFiles } from '../../texts/files/panel.js';
import { type QuestionSlotPlace, samePlace } from '../../texts/files/session.js';
import { createFileSlot, type FileSlot } from '../../texts/files/slot.js';
import { type Control, HOME_ATTRIBUTE, removeButton, selectControl, textControl } from '../form/fields.js';
import { createThingHead } from '../things/head.js';
import { explanationOf, sectionHead } from '../things/section.js';
import { createUsesView, lackLine } from '../things/uses.js';
import { buttonIconMarkup, createIconPicker, NO_ICON_GLYPH, NO_ICON_KEY } from './button-icon.js';
import './questions.css';

/** The map's files as the question's picture slot takes them. */
export type QuestionFiles = Pick<PageFiles, 'context' | 'view' | 'upload' | 'dismiss' | 'listen'>;

/** What the computer answer's list holds for none: the question stays open for a computer seat. */
const NO_PICK = '';
/** The answers a question may offer, counted from 1. */
const ANSWER_NUMBERS = Array.from({ length: MISSION_QUESTION_MAX_ANSWERS }, (_, at) => at + 1);

export interface QuestionFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** The map's language, which the title, the text and the answers' words are written in. */
  readonly language: () => Language;
  readonly languageTag: () => string;
  readonly texts: () => TextsDocument;
  /** The main map or the sub-map whose questions the form edits. */
  readonly subMap: SubMapId | null;
  /** The map's files, read once the form shows a question: its picture is one of them. */
  readonly files: () => QuestionFiles;
  readonly rename: (id: QuestionId, typed: string) => LabelRefusal | null;
  readonly delete: (id: QuestionId) => void;
  /** Write `typed` as the text `field` of question `id`. */
  readonly writeText: (id: QuestionId, field: QuestionField, typed: string) => void;
  readonly set: (id: QuestionId, change: QuestionSetting) => void;
  /** Add an answer after the last one of `question`. */
  readonly addAnswer: (question: Question) => void;
  /** Remove answer `answer` of `question`, through a dialog while a rule waits for it. */
  readonly removeAnswer: (question: Question, answer: number) => void;
  readonly open: (line: ThingLine) => void;
  readonly showAll: (question: Question) => void;
  /** Add a rule that asks `question`, and one that waits for its answer `answer`. */
  readonly addAsking: (question: Question) => void;
  readonly addAnswered: (question: Question, answer: number) => void;
}

export interface QuestionForm {
  readonly element: HTMLElement;
  show(question: Question): void;
  focusName(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
  /** Put the keyboard on the words of answer `answer` once the form shows it. */
  focusAnswer(answer: number): void;
  /** Answer `answer` went: the keyboard goes to the cross of the one in its place, else to „Dodaj”. */
  focusAfterRemoval(answer: number): void;
}

/** A label over a control and its explanation, the note under them. */
function setting(
  words: EditorMessages['rules'],
  label: string,
  control: HTMLElement,
  note: Note | null,
  ...explained: string[]
): HTMLElement {
  const section = element('section', 'editor-thing__setting');
  const line = element('div', 'editor-form__line');
  const name = element('span', '');
  write(name, label);
  const means = explanationOf(words, label, ...explained);
  line.append(name, control, means.button);
  section.append(line, means.text, ...(note === null ? [] : [note.element]));
  note?.clearsOnLeaving(section);
  return section;
}

/** One answer's line of the form: its words, the button that opens its pictures and its cross. */
interface AnswerLine {
  readonly line: HTMLElement;
  readonly words: Control<Question> & { readonly element: HTMLElement };
  readonly picture: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
}

/**
 * A question's form: its name and number, what a question is, its title and longer text in the map's
 * language, the picture beside them, its answers with their words and pictures, the answer a computer
 * seat picks, and the lines of the rules that ask it, close it and wait for its answers, each a link,
 * with a way to add the rule each lacks.
 */
export function createQuestionForm(deps: QuestionFormDeps): QuestionForm {
  const { words, reading, index } = deps;
  const own = words.questions;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let shown: Question | null = null;
  /** The answer whose pictures stand open under it, or null. */
  let picking: number | null = null;
  /** The answer whose words take the keyboard at the next show, or null. */
  let focusing: number | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    explain: words.things.explainThing,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
  });
  const set = (change: QuestionSetting): void => {
    if (shown !== null) deps.set(shown.id, change);
  };
  const language = { language: deps.languageTag() };

  /** A text field of the question in the map's language, the words it holds in another language as its
   *  placeholder; `emptied` says what an emptied one keeps. */
  const textOf = (
    key: string,
    label: string,
    held: (question: Question) => TextId | undefined,
    field: QuestionField,
    note: Note,
    none: string,
    emptied: string | null,
    lines = false,
  ): Control<Question> & { readonly element: HTMLElement } =>
    textControl<Question>({
      key,
      label,
      read(question) {
        const id = held(question);
        const record = id === undefined ? undefined : deps.texts().texts[id];
        const written = record?.[deps.language()] ?? '';
        const fallback = written === '' ? localizedMapText(record, deps.language()) : undefined;
        return { text: written, fallback: fallback ?? none };
      },
      open: () => true,
      waits: '',
      note,
      emptied,
      longest: MAX_TEXT_CHARS,
      ...(lines ? { lines: true as const } : {}),
      write(typed) {
        if (shown !== null) deps.writeText(shown.id, field, typed);
      },
    });

  const titleLabel = formatMessage(own.title, language);
  const titleNote = createNote(true);
  const title = textOf(
    'question.title',
    titleLabel,
    (question) => question.title,
    { field: 'title' },
    titleNote,
    '',
    own.titleKept,
  );
  const textLabel = formatMessage(own.text, language);
  const textNote = createNote(true);
  const text = textOf(
    'question.text',
    textLabel,
    (question) => question.text,
    { field: 'text' },
    textNote,
    own.textNone,
    null,
    true,
  );

  /** The picture's slot, a list of the map's pictures and „Dodaj plik”, made once the form first shows
   *  a question, as the map's files are read only then. */
  let pictureSlot: FileSlot | null = null;
  const pictureBox = element('div', '');
  const placeOf = (question: Question): QuestionSlotPlace => ({
    kind: 'question',
    subMap: deps.subMap,
    question: question.id,
  });
  function slotOf(): FileSlot {
    if (pictureSlot !== null) return pictureSlot;
    const files = deps.files();
    const slot = createFileSlot(files.context, { kind: 'picture' }, own.picture, {
      pick(id) {
        if (shown === null) return;
        const place = placeOf(shown);
        set({ setting: 'picture', value: id });
        files.dismiss(place);
      },
      upload(file) {
        if (shown !== null) files.upload(file, placeOf(shown));
      },
      dismiss() {
        if (shown === null) return;
        files.dismiss(placeOf(shown));
        slot.focus();
      },
    });
    files.listen({
      changed: showPictureSlot,
      refused(place) {
        if (shown === null || !samePlace(place, placeOf(shown))) return;
        showPictureSlot();
        slot.focusRefusal();
      },
    });
    pictureBox.append(slot.element);
    pictureSlot = slot;
    return slot;
  }
  /** The slot as the shown question's picture and its uploads stand. */
  function showPictureSlot(): void {
    if (shown === null) return;
    slotOf().show(deps.files().view(shown.picture ?? null, placeOf(shown)));
  }

  const picker = createIconPicker({
    key: 'question.icon',
    label: own.answers,
    names: words.buttons.icons,
    pick: (icon: ButtonIcon) => pickPicture(icon),
    none: { label: own.noIcon, pick: () => pickPicture(null) },
  });
  /** The open answer's picture set to `icon`, null for none; the keyboard back on its button. */
  function pickPicture(icon: ButtonIcon | null): void {
    const answer = picking;
    if (answer === null) return;
    closePictures();
    set({ setting: 'answerIcon', answer, value: icon });
    answers[answer - 1]?.picture.focus();
  }
  setHidden(picker.element, true);
  picker.element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || picking === null) return;
    event.preventDefault();
    const answer = picking;
    closePictures();
    answers[answer - 1]?.picture.focus();
  });
  function closePictures(): void {
    picking = null;
    setHidden(picker.element, true);
    for (const each of answers) each.picture.setAttribute('aria-expanded', 'false');
  }

  const answerNote = createNote(true);
  const answers: readonly AnswerLine[] = ANSWER_NUMBERS.map((number) => {
    const line = element('div', 'editor-form__line editor-question__answer');
    const label = formatMessage(own.answer, { number, ...language });
    const name = element('span', '');
    write(name, label);
    const field: QuestionField = { field: 'answer', answer: number };
    const answerWords = textOf(
      `question.answer.${number}`,
      label,
      (question) => question.answers[number - 1]?.text,
      field,
      answerNote,
      '',
      own.answerKept,
    );
    const pictureLabel = formatMessage(own.answerIcon, { number });
    const picture = button('on-button editor-question__picture');
    picture.setAttribute(KEY_ATTRIBUTE, `question.answer.${number}.icon`);
    picture.setAttribute('aria-label', pictureLabel);
    picture.setAttribute('aria-expanded', 'false');
    picture.addEventListener('click', () => {
      if (picking === number) {
        closePictures();
        return;
      }
      closePictures();
      picking = number;
      picture.setAttribute('aria-expanded', 'true');
      line.after(picker.element);
      picker.show(shown?.answers[number - 1]?.icon ?? null, true);
      setHidden(picker.element, false);
      picker.focus();
    });
    const remove = removeButton(
      formatMessage(own.removeAnswer, { number }),
      `question.answer.${number}.remove`,
    );
    remove.addEventListener('click', () => {
      if (shown !== null) deps.removeAnswer(shown, number);
    });
    line.append(name, answerWords.element, picture, remove);
    return { line, words: answerWords, picture, remove };
  });
  const addAnswer = button('on-button editor-question__add');
  addAnswer.setAttribute(KEY_ATTRIBUTE, 'question.addAnswer');
  write(addAnswer, own.addAnswer);
  addAnswer.addEventListener('click', () => {
    if (shown !== null) deps.addAnswer(shown);
  });
  const answerRows = element('div', 'editor-thing__rows');
  answerRows.append(...answers.map((each) => each.line), picker.element, addAnswer, answerNote.element);
  answerNote.clearsOnLeaving(answerRows);
  const answersNote = formatMessage(own.answersNote, {
    min: MISSION_QUESTION_MIN_ANSWERS,
    max: MISSION_QUESTION_MAX_ANSWERS,
  });
  const answersSection = element('section', 'editor-thing__setting');
  answersSection.append(sectionHead(own.answers, explanationOf(words, own.answers, answersNote)), answerRows);

  /** `picture` showing `icon`, or that its answer has none; drawn anew only for another one. */
  function showPicture(picture: HTMLButtonElement, icon: ButtonIcon | undefined): void {
    const drawn = icon ?? NO_ICON_KEY;
    if (picture.dataset.icon === drawn) return;
    picture.dataset.icon = drawn;
    picture.innerHTML = icon === undefined ? NO_ICON_GLYPH : buttonIconMarkup(icon);
    setTip(picture, icon === undefined ? own.noIcon : words.buttons.icons[icon]);
  }

  /** The words answer `at`, counted from 0, of `question` reads in the shown language. */
  const answerText = (question: Question, at: number): string =>
    reading.names.question(question.id)?.answers[at] ?? formatMessage(own.answerProposed, { number: at + 1 });
  const computer = selectControl<Question>({
    key: 'question.computer',
    label: own.computer,
    read: (question) => (question.computerAnswer === undefined ? NO_PICK : String(question.computerAnswer)),
    choices: (question) => [
      { id: NO_PICK, label: own.computerNone },
      ...question.answers.map((_, at) => ({
        id: String(at + 1),
        label: formatMessage(own.computerAnswer, { number: at + 1, text: answerText(question, at) }),
      })),
    ],
    write: (id) => set({ setting: 'computerAnswer', value: id === NO_PICK ? null : Number(id) }),
  });

  const uses = createUsesView({
    words,
    heading: own.usedBy,
    reading,
    open: deps.open,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });
  const unasked = lackLine(own.unasked, own.addAsking, () => {
    if (shown !== null) deps.addAsking(shown);
  });
  const unanswered = ANSWER_NUMBERS.map((number) =>
    lackLine(formatMessage(own.unanswered, { number }), formatMessage(own.addAnswered, { number }), () => {
      if (shown !== null) deps.addAnswered(shown, number);
    }),
  );
  const pictureSection = setting(words, own.picture, element('span', ''), null, own.pictureNote);
  pictureSection.append(pictureBox);
  root.append(
    head.element,
    setting(words, titleLabel, title.element, titleNote, own.titleNote),
    setting(words, textLabel, text.element, textNote, own.textNote),
    pictureSection,
    answersSection,
    setting(words, own.computer, computer.element, null, own.computerNote),
    uses.element,
    unasked.element,
    ...unanswered.map((each) => each.element),
  );

  return {
    element: root,
    show(question) {
      if (shown?.id !== question.id) closePictures();
      shown = question;
      const slot = idNumber(question.id);
      head.show({
        field: own.name,
        label: question.label,
        unnamed: reading.names.question(question.id)?.label ?? words.slots.questionUnnamed,
        number: formatMessage(words.slots.slot, { slot }),
        about: [own.lead, formatMessage(own.about, { slot })],
      });
      title.show(question, true);
      text.show(question, true);
      showPictureSlot();
      const count = question.answers.length;
      for (const [at, each] of answers.entries()) {
        const answer = question.answers[at];
        setHidden(each.line, answer === undefined);
        if (answer === undefined) continue;
        each.words.show(question, true);
        showPicture(each.picture, answer.icon);
        each.remove.disabled = count <= MISSION_QUESTION_MIN_ANSWERS;
        setTip(
          each.remove,
          count <= MISSION_QUESTION_MIN_ANSWERS
            ? formatMessage(own.answersFew, { count: MISSION_QUESTION_MIN_ANSWERS })
            : formatMessage(own.removeAnswer, { number: at + 1 }),
        );
      }
      if (picking !== null && picking > count) closePictures();
      if (picking !== null) picker.show(question.answers[picking - 1]?.icon ?? null, true);
      const full = count >= MISSION_QUESTION_MAX_ANSWERS;
      addAnswer.disabled = full;
      setTip(addAnswer, full ? formatMessage(own.answersFull, { count: MISSION_QUESTION_MAX_ANSWERS }) : '');
      computer.show(question, true);
      const lines = questionLines(index, question.id);
      uses.show(
        QUESTION_ROLES.map((role) => ({ title: own.roles[role], lines: lines.get(role) ?? [] })),
        rulesNaming(index, question.id),
        // A question no rule names has none that asks it, which the line under says.
        null,
      );
      unasked.show((lines.get('asks')?.length ?? 0) === 0);
      const waited = pickedAnswers(index, question.id);
      for (const [at, each] of unanswered.entries()) each.show(at < count && !waited.has(at + 1));
      const focus = focusing;
      focusing = null;
      if (focus !== null && focus <= count) answers[focus - 1]?.words.element.focus();
    },
    focusName: () => head.focusName(),
    focusRule: (rule) => uses.focusRule(rule),
    focusAnswer(answer) {
      focusing = answer;
    },
    focusAfterRemoval(answer) {
      const left = Math.min(answer, shown?.answers.length ?? 0);
      const cross = answers[left - 1]?.remove;
      (cross === undefined || cross.disabled ? addAnswer : cross).focus();
    },
  };
}
