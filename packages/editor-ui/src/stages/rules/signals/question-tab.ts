import { MISSION_QUESTION_MIN_ANSWERS, MISSION_QUESTIONS } from '@open-northland/data';
import { freeLabel, type MapModel, type MapScopeModel } from '@open-northland/editor/model';
import {
  addQuestion,
  addQuestionAnswer,
  deleteQuestion,
  deleteQuestionAnswer,
  listedQuestions,
  type NamingLine,
  type QuestionSetting,
  type ScriptEdit,
  type ScriptIndex,
  setQuestion,
  type TextScriptEdit,
  type ThingLine,
  writeQuestionText,
} from '@open-northland/editor/rules';
import type { QuestionField } from '@open-northland/editor/texts';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import {
  type FolderId,
  idNumber,
  type Question,
  type QuestionId,
  type ScriptDocument,
} from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { RuleReading } from '../../../reading/reading.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { noteCard } from '../../../shell/frame/panels.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { UseCandidate } from '../list/use-candidates.js';
import { openThingDeleteDialog } from '../things/delete-dialog.js';
import { createThingTab, listChange, type ThingTab } from '../things/tab.js';
import { addLinedRule } from './lined-rule.js';
import { createQuestionForm, type QuestionFiles } from './question-form.js';

const KIND = 'question';
/** The list of a script without questions, one array so two such scripts list the same. */
const NO_QUESTIONS: readonly Question[] = [];
/** The condition that waits for an answer to a question. */
const ANSWERED = 'questionAnswered';

export interface QuestionsTabDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly commit: (edit: ScriptEdit) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Show this part of „Akcje”, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  /** The map's files, which a question's picture is one of. */
  readonly files: () => QuestionFiles;
}

/** The lines of the rules that wait for answer `answer` of question `id`, in run order. */
function linesAwaiting(index: ScriptIndex, id: QuestionId, answer: number): NamingLine[] {
  return index.usesOf(id).flatMap((use) => {
    if (use.where !== 'line' || use.kind !== ANSWERED) return [];
    const line = index.rule(use.rule)?.rule.conditions[use.index];
    return line?.kind === ANSWERED && line.answer === answer
      ? [{ rule: use.rule, list: use.list, index: use.index }]
      : [];
  });
}

/**
 * „Wybory” of the „Akcje” tab: the questions of the map, with „Dodaj” and, per row, the name or title, its
 * number and how many answers it offers, and „14 reguł” or „bez reguł”; the chosen one's form beside
 * them. A new question reads „Wybór n” and offers „Opcja 1” and „Opcja 2” until the author writes its words.
 */
export function createQuestionsTab(deps: QuestionsTabDeps): ThingTab<Question> {
  const { words, model, reading, index, scope } = deps;
  const own = words.rules.questions;
  const { slots } = words.rules;
  const { values } = words.rules.vocabulary;
  const script = (): ScriptDocument => scope.script;
  const nameOf = (question: Question): string =>
    reading.names.question(question.id)?.label ?? slots.questionUnnamed;
  /** A question as running text names it: „„Druid””. */
  const quoted = (question: Question): string => formatMessage(values.quoted, { text: nameOf(question) });
  const full = formatMessage(own.full, { count: MISSION_QUESTIONS });
  const lined = { ...deps, script };
  const answerWords = (number: number): string => formatMessage(own.answerProposed, { number });
  let dialog: { close(): void } | null = null;

  return createThingTab<typeof KIND, Question>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    // The tab lists nothing yet: what a question is.
    const intro = noteCard(own.part, own.lead);
    const form = createQuestionForm({
      words: words.rules,
      reading,
      index,
      language: () => model.meta.language,
      languageTag: () => bcp47Tag(model.meta.language).toUpperCase(),
      texts: () => scope.texts,
      subMap: scope.subMap,
      files: deps.files,
      rename: actions.rename,
      delete: actions.delete,
      writeText,
      set: (id: QuestionId, change: QuestionSetting) => deps.commit(setQuestion(script(), id, change)),
      addAnswer,
      removeAnswer,
      open: deps.openLine,
      showAll: (question) => deps.showUsers({ referent: question.id, kind: KIND, name: nameOf(question) }),
      addAsking: (question) =>
        addLinedRule(
          lined,
          formatMessage(own.askingRuleName, { name: quoted(question) }),
          { list: 'actions', line: { kind: 'askQuestion', question: question.id, seat: null } },
          'askingRule',
        ),
      addAnswered: (question, answer) =>
        addLinedRule(
          lined,
          formatMessage(own.answeredRuleName, { number: answer, name: quoted(question) }),
          { list: 'conditions', line: { kind: ANSWERED, question: question.id, answer, seat: null } },
          'answeredRule',
        ),
    });
    detail.append(intro, form.element);

    /** Write the text `field` typed; said in a toast once the text ids ran out. */
    function writeText(id: QuestionId, field: QuestionField, typed: string): void {
      const edit = writeQuestionText(scope, id, field, model.meta.language, typed);
      if (edit.refused !== null) deps.toast(refusalText(words, edit.refused));
      else if (edit.script !== edit.base || edit.records.size > 0) deps.commitText(edit);
    }

    /** A new last answer of `question` reading „Opcja n”, the keyboard then on its words. */
    function addAnswer(question: Question): void {
      const number = question.answers.length + 1;
      const edit = addQuestionAnswer(
        script(),
        scope.texts,
        model.meta.language,
        question.id,
        answerWords(number),
      );
      if (edit.answer === null) {
        deps.toast(refusalText(words, edit.refused ?? 'noFreeId', own.answersFull));
        return;
      }
      form.focusAnswer(edit.answer);
      deps.commitText(edit);
    }

    /** Answer `answer` of `question` removed, after a dialog while a rule waits for it. */
    function removeAnswer(question: Question, answer: number): void {
      const said = own.answerDeleting;
      const run = (): void => {
        deps.commitText(deleteQuestionAnswer(scope, question.id, answer));
        form.focusAfterRemoval(answer);
        deps.toastUndo(formatMessage(said.deleted, { number: answer }));
      };
      const lines = linesAwaiting(index, question.id, answer);
      if (lines.length === 0) {
        run();
        return;
      }
      dialog = openThingDeleteDialog({
        words: words.rules,
        localeTag: bcp47Tag(),
        scale: deps.scale(),
        title: formatMessage(said.title, { number: answer }),
        confirm: said.confirm,
        lines,
        counted: said.lines,
        line: reading.namingLine,
        notes: [],
        deleted: run,
        closed: () => {
          dialog = null;
        },
      });
    }

    /** A new question titled by the first „Wybór n” no other reads, offering the fewest answers. */
    function addThing(_kind: typeof KIND, note: Note, made: (id: QuestionId) => void): void {
      const named = listedQuestions(script()).map((question) => ({
        label: reading.names.question(question.id)?.label,
      }));
      const title = freeLabel(named, (number) => formatMessage(own.proposed, { number }));
      const answers = Array.from({ length: MISSION_QUESTION_MIN_ANSWERS }, (_, at) => answerWords(at + 1));
      const edit = addQuestion(script(), scope.texts, model.meta.language, title, answers);
      if (edit.id === null) {
        if (edit.refused === 'listFull') note.say(full);
        else if (edit.refused !== null) deps.toast(refusalText(words, edit.refused));
        return;
      }
      deps.commitText(edit);
      made(edit.id);
    }

    return {
      label: own.part,
      kinds: [KIND],
      sections: {
        question: { title: own.part, add: { ...own.add, icon: THING_GLYPH.question }, none: own.none },
      },
      sources: (of) => [of.questions ?? NO_QUESTIONS],
      kindOf: () => KIND,
      row: (question) => {
        const count = question.answers.length;
        const answers = formatMessage(reading.context.plural(count, own.answerCount), { count });
        return {
          name: nameOf(question),
          detail: formatMessage(own.detail, { slot: idNumber(question.id), answers }),
        };
      },
      // A full list refuses „Dodaj”, its reason in the tooltip and in the note a press says.
      refusal: (of) => ((of.questions?.length ?? 0) < MISSION_QUESTIONS ? null : full),
      add: addThing,
      detail: {
        element: detail,
        show(question) {
          setHidden(intro, question !== null);
          setHidden(form.element, question === null);
          if (question !== null) form.show(question);
        },
        focusOpened: () => form.focusName(),
        focusName: () => form.focusName(),
        focusChanged: () => form.focusName(),
        focusRule: (rule) => form.focusRule(rule),
      },
      changed(before, now) {
        const was = before.questions ?? NO_QUESTIONS;
        const is = now.questions ?? NO_QUESTIONS;
        return was === is ? null : listChange(was, is);
      },
      deleting: (question) => ({
        title: formatMessage(own.deleting.title, { name: quoted(question) }),
        confirm: own.deleting.confirm,
        deleted: formatMessage(own.deleting.deleted, { name: quoted(question) }),
        lines: own.deleting.lines,
        notes: [],
      }),
      // The title, the longer text and the answers' words go with the question where nothing else names them.
      commitDeletion: (question) => deps.commitText(deleteQuestion(scope, question.id)),
      documents: () => [scope.texts, model.meta],
      dialog: () => dialog,
    };
  });
}
