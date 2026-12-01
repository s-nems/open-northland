import { MAP_GOAL_GOODS_MAX } from '@open-northland/data';
import type { FolderId, ScriptDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { EditorDocument, MapModel } from '@open-northland/editor/model';
import {
  blankGoal,
  commitEndingEdit,
  duration,
  type EditedEnding,
  type Ending,
  type EndingReading,
  type EndingSetting,
  endingSeats,
  endsByLastStanding,
  readEnding,
  type ScriptIndex,
  type SentenceContext,
  setEnding,
  slotPick,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../hud/dom/parts/dropdown.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { paintMark } from '../../shell/marks.js';
import { createNote } from '../../shell/note.js';
import type { ToastActions } from '../../shell/toast.js';
import type { ContentChoice } from './addons/choices.js';
import { type Control, field, numberControl, selectControl } from './addons/fields.js';
import { typedTexts } from './addons/parts.js';
import { DELETE_DIALOG_WIDTH } from './delete-dialog.js';
import { noteLine } from './listing.js';
import type { MapNames } from './names.js';
import { declaresVerdict } from './query.js';
import { type AmountRow, amountRows } from './recipes/fields.js';

/** Editor design values, which the map does not store until a choice
 *  writes them: a goods or people ending counts to 200, a time limit falls at 60:00. */
const DEFAULT_AMOUNT = 200;
const SECONDS_PER_MINUTE = 60;
const DEFAULT_LIMIT_MINUTES = 60;
/** A goods ending counts one good at least: with none the game would declare a winner at once. */
const LEAST_GOODS = 1;
/** A time limit falls after at least one second of play: at 0 it would end the match at once. */
const LEAST_LIMIT_SECONDS = 1;
const WARNING_SIGN = '!';

/** The entries of the select: „Mieszkańcy” holds both counts of people, which its detail tells apart. */
const ENTRIES = ['eliminate', 'goods', 'people', 'timeLimit', 'ownRules'] as const;
type EndingEntry = (typeof ENTRIES)[number];
const entryNamed = (id: string): EndingEntry | undefined => ENTRIES.find((entry) => entry === id);
/** The entries each kind of map offers: a skirmish names nobody a time
 *  limit could make the winner. */
const OFFERED: Readonly<Record<EditorDocument['kind'], readonly EndingEntry[]>> = {
  skirmish: ['eliminate', 'goods', 'people', 'ownRules'],
  scenario: ['eliminate', 'goods', 'people', 'timeLimit', 'ownRules'],
};

/** The numbers the detail's fields hold, kept for the session per map so a choice taken again finds
 *  them. */
interface EndingDraft {
  amount: number;
  /** The goods a goods ending counts, all of which the winner gathers. */
  goods: AmountRow[];
  people: 'inhabitants' | 'soldiers';
  seconds: number;
  outcome: 'won' | 'lost';
}

/** The name of `choice` on a map of `kind`: the eliminate ending is „Ostatni na mapie” on a skirmish,
 *  whose game sees it out, and „Pokonanie rywali” on a scenario, whose rule does. */
export function endingName(
  names: EditorMessages['players']['ending']['choices'],
  choice: Ending,
  kind: EditorDocument['kind'],
): string {
  if (choice === 'eliminate') return kind === 'scenario' ? names.eliminateScenario : names.eliminate;
  return names[choice];
}

const entryOf = (choice: Ending): EndingEntry =>
  choice === 'inhabitants' || choice === 'soldiers' ? 'people' : choice;

/** The setting `entry` writes with the numbers of `draft`. */
function settingOf(entry: EndingEntry, draft: EndingDraft): EndingSetting {
  switch (entry) {
    case 'eliminate':
    case 'ownRules':
      return { choice: entry };
    case 'goods':
      return { choice: 'goods', goods: draft.goods.map(({ slug, amount }) => ({ good: slug, amount })) };
    case 'people':
      return { choice: draft.people, amount: draft.amount };
    case 'timeLimit':
      return { choice: 'timeLimit', seconds: draft.seconds, outcome: draft.outcome };
  }
}

/** `draft` with the numbers `setting` holds. */
function heldIn(draft: EndingDraft, setting: EndingSetting | null): void {
  switch (setting?.choice) {
    case 'goods':
      draft.goods = setting.goods.map(({ good, amount }) => ({ slug: good, amount }));
      return;
    case 'inhabitants':
    case 'soldiers':
      draft.people = setting.choice;
      draft.amount = setting.amount;
      return;
    case 'timeLimit':
      draft.seconds = setting.seconds;
      draft.outcome = setting.outcome;
      return;
    default:
      return;
  }
}

export interface EndingLineDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly index: ScriptIndex;
  readonly names: MapNames;
  /** What a sentence's time reads with. */
  readonly context: SentenceContext;
  /** The goods a goods ending may count, by name. */
  readonly goods: readonly ContentChoice[];
  /** Show on the Reguły tab the rules that declare a win or a defeat. */
  readonly showRules: () => void;
  readonly openPlayers: () => void;
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** Undo the last step, as the toast's „Cofnij” does. */
  readonly undo: () => void;
  readonly scale: () => number;
  /** The dialog the line opened, while it is open; null once it closed. */
  readonly dialog: (open: { close(): void } | null) => void;
}

/** The line over the Reguły tabs that says how the match ends and changes it. */
export interface EndingLine {
  readonly element: HTMLElement;
  /** Read the map again, where the editor's document or its script changed. */
  update(): void;
  /** Reguły opened: write the rule a choice waited for, or wrote for other players, now that the map
   *  has the players it names, and say so. */
  opened(): void;
}

/**
 * „Jak kończy się gra” over the Reguły tabs: the select of the choices the
 * map's kind offers, a state word, and „Szczegóły” with the numbers of the choice and what it writes.
 * A choice is written by `setEnding` as one undo step with the editor's document; rules or goal table rows
 * of the ending the author changed stay or go only by the author's word in a dialog, and a folder that
 * goes says so in a toast with „Cofnij”.
 */
export function createEndingLine(deps: EndingLineDeps): EndingLine {
  const { words, model } = deps;
  const own = words.rules.ending;
  const said = words.rules.list.ending;
  const names = words.players.ending.choices;
  const form = words.rules.addons.form;
  const tag = (): string => bcp47Tag();
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, tag()), { count });
  const quoted = (text: string): string => formatMessage(words.rules.vocabulary.values.quoted, { text });
  const amounts = boundsOf(slotPick({ list: 'conditions', line: blankGoal('goodsAmount') }, 'amount'));
  const timeBounds = boundsOf(slotPick({ list: 'conditions', line: blankGoal('timePassed') }, 'seconds'));
  const seconds = { min: Math.max(LEAST_LIMIT_SECONDS, timeBounds.min), max: timeBounds.max };
  const draft: EndingDraft = {
    amount: DEFAULT_AMOUNT,
    goods: deps.goods.slice(0, LEAST_GOODS).map((choice) => ({ slug: choice.slug, amount: DEFAULT_AMOUNT })),
    people: 'inhabitants',
    seconds: DEFAULT_LIMIT_MINUTES * SECONDS_PER_MINUTE,
    outcome: 'won',
  };
  let detailOpen = false;
  /** The editor's document an automatic write of the ending was made from, which an undo of it puts
   *  back. */
  let autoWrote: EditorDocument | null = null;

  const root = element('div', 'editor-rules__ending');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', said.label);
  const head = element('div', 'editor-rules__ending-head');
  const caption = element('span', 'editor-rules__ending-label');
  write(caption, said.label);
  const choiceNote = createNote();
  const select = selectControl<EndingReading>({
    key: 'ending.choice',
    label: said.label,
    read: (reading) => entryOf(reading.choice),
    choices: () => offered(),
    write: (id) => {
      const entry = entryNamed(id);
      if (entry !== undefined) choose(settingOf(entry, draft));
    },
    unknown: (id) => {
      const entry = entryNamed(id);
      return entry === undefined ? id : entryName(entry);
    },
  });
  const state = element('span', 'editor-rules__ending-state');
  const mark = element('span', 'editor-mark');
  paintMark(mark, 'warnings', WARNING_SIGN);
  setTip(mark, own.noWin);
  mark.setAttribute('aria-label', own.noWin);
  const rules = element('span', 'editor-rules__ending-rules');
  const show = button('editor-rules__link');
  write(show, said.show);
  show.addEventListener('click', deps.showRules);
  const toggle = button('editor-rules__ending-more', GLYPH.down);
  const toggleText = element('span', '');
  toggle.prepend(toggleText);
  toggle.addEventListener('click', () => {
    detailOpen = !detailOpen;
    draw(true);
  });
  head.append(caption, select.element, state, mark, toggle);
  // Under „Własne reguły” a second line counts the rules that decide the match.
  const verdicts = element('div', 'editor-rules__ending-counts');
  verdicts.append(rules, show);

  const detail = element('div', 'editor-rules__ending-detail');
  detail.id = 'editor-rules-ending-detail';
  toggle.setAttribute('aria-controls', detail.id);
  const sentence = element('p', 'editor-note');
  const fields = element('div', 'editor-rules__ending-fields');
  const notes = element('div', 'editor-rules__ending-notes');
  const openPlayers = button('on-button');
  write(openPlayers, own.detail.openPlayers);
  openPlayers.addEventListener('click', deps.openPlayers);
  const writeNow = button('on-button');
  write(writeNow, own.detail.write);
  writeNow.addEventListener('click', () => {
    const reading = readEnding(model.editor, model.main.script);
    apply(reading.setting ?? settingOf(entryOf(reading.choice), draft));
    writeNow.focus();
  });
  detail.append(sentence, fields, notes, openPlayers, writeNow);
  root.append(head, choiceNote.element, verdicts, detail);
  choiceNote.clearsOnLeaving(root);

  // ---------- the detail's fields ----------
  const fieldNote = createNote(true);
  /** A field's value put into the draft, then the choice in place written with the draft's numbers. */
  const rewrite =
    <Value>(put: (value: Value) => void) =>
    (value: Value) => {
      put(value);
      choose(settingOf(entryOf(readEnding(model.editor, model.main.script).choice), draft));
    };
  const amount = numberControl<EndingReading>({
    key: 'ending.amount',
    label: own.fields.amount,
    read: () => draft.amount,
    bounds: () => amounts,
    tip: form.bounds,
    note: fieldNote,
    texts: typedTexts(form, 'number'),
    write: rewrite<number>((value) => {
      draft.amount = value;
    }),
  });
  // The goods all count at once, as the game reads a goal table row or the rule's conditions.
  const goods = amountRows(
    {
      words,
      changed: () => choose(settingOf(entryOf(readEnding(model.editor, model.main.script).choice), draft)),
    },
    {
      key: 'ending.goods',
      caption: own.fields.goods,
      add: own.fields.addGood,
      remove: own.fields.removeGood,
      amount: own.fields.amount,
      choices: () => deps.goods,
      rows: () => draft.goods,
      bounds: amounts,
      fresh: DEFAULT_AMOUNT,
      most: MAP_GOAL_GOODS_MAX,
      least: LEAST_GOODS,
    },
  );
  const people = selectControl<EndingReading>({
    key: 'ending.people',
    label: own.fields.people,
    read: () => draft.people,
    choices: () => [
      { id: 'inhabitants', label: own.fields.inhabitants },
      { id: 'soldiers', label: own.fields.soldiers },
    ],
    write: rewrite<string>((id) => {
      draft.people = id === 'soldiers' ? 'soldiers' : 'inhabitants';
    }),
  });
  const time = numberControl<EndingReading>({
    key: 'ending.time',
    label: own.fields.time,
    read: () => draft.seconds,
    bounds: () => seconds,
    tip: form.timeTip,
    note: fieldNote,
    texts: typedTexts(form, 'time'),
    clock: true,
    write: rewrite<number>((value) => {
      draft.seconds = value;
    }),
  });
  const outcome = selectControl<EndingReading>({
    key: 'ending.outcome',
    label: own.fields.outcome,
    read: () => draft.outcome,
    choices: () => [
      { id: 'won', label: own.fields.won },
      { id: 'lost', label: own.fields.lost },
    ],
    write: rewrite<string>((id) => {
      draft.outcome = id === 'lost' ? 'lost' : 'won';
    }),
  });
  const fieldOf = (label: string, control: Control<EndingReading>) => ({
    element: field(label, control.element, null, createNote()).element,
    control,
  });
  const shown = {
    amount: fieldOf(own.fields.amount, amount),
    goods: { element: goods.element, control: { element: goods.element, show: () => goods.show() } },
    people: fieldOf(own.fields.people, people),
    time: fieldOf(own.fields.time, time),
    outcome: fieldOf(own.fields.outcome, outcome),
  };
  fields.append(...Object.values(shown).map((each) => each.element), fieldNote.element);
  fieldNote.clearsOnLeaving(fields);

  function offered(): DropdownChoice<string>[] {
    return OFFERED[model.editor.kind].map((entry) => ({
      id: entry,
      label: entryName(entry),
      ...(entry === 'goods' && deps.goods.length === 0 ? { disabled: true } : {}),
    }));
  }
  function entryName(entry: EndingEntry): string {
    return endingName(names, entry === 'people' ? 'inhabitants' : entry, model.editor.kind);
  }
  /** The name a choice gives its folder: the select's, the count of people told apart. */
  function choiceName(choice: Ending): string {
    return endingName(names, choice, model.editor.kind);
  }
  const seat = (number: number): string => deps.names.seatText(number);
  const peopleText = (choice: 'inhabitants' | 'soldiers', count: number): string =>
    counted(choice === 'soldiers' ? own.soldiers : own.inhabitants, count);
  const folderLabel = (id: FolderId | undefined): string | null => {
    const at = model.main.script.folders.findIndex((folder) => folder.id === id);
    const folder = model.main.script.folders[at];
    if (folder === undefined) return null;
    return quoted(folder.label ?? formatMessage(words.rules.list.folderName, { number: at + 1 }));
  };

  // ---------- writing a choice ----------
  /** Write `setting`, asking first where the author changed what the editor wrote. */
  function choose(setting: EndingSetting): void {
    const reading = readEnding(model.editor, model.main.script);
    if (reading.written !== 'edited') {
      apply(setting);
      return;
    }
    const folder = folderLabel(model.editor.ending.folder);
    const dialog = openEditorDialog({
      title: folder === null ? own.ask.rowsTitle : formatMessage(own.ask.title, { folder }),
      width: DELETE_DIALOG_WIDTH,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      closed: () => {
        deps.dialog(null);
        // A cancelled choice leaves the select on the choice in place.
        draw(true);
      },
      actions: {
        cancel: own.ask.cancel,
        choices: [{ label: own.ask.remove, run: () => apply(setting, 'remove') }],
        primary: { label: own.ask.keep, run: () => apply(setting, 'keep') },
      },
    });
    dialog.body.append(noteLine(own.ask.text));
    deps.dialog(dialog);
  }

  /** Write `setting` as one step, the author's word on changed ending rules or rows in `edited`. */
  function apply(setting: EndingSetting, edited?: EditedEnding): void {
    const { editor } = model;
    const { script } = model.main;
    const gone = editor.ending.folder;
    const emptied = gone === undefined ? 0 : emptiedLines(script, gone);
    const goneName = folderLabel(gone);
    const edit = setEnding(editor, script, setting, choiceName(setting.choice), edited);
    if (edit.refused !== null) {
      choiceNote.say(words.shell.noFreeId);
      draw(true);
      return;
    }
    commitEndingEdit(model, deps.history, edit);
    detailOpen = true;
    draw(false);
    const parts: string[] = [];
    if (edit.removed.folder !== null && goneName !== null) {
      parts.push(formatMessage(own.removed, { folder: goneName }));
      if (emptied > 0) parts.push(counted(own.emptied, emptied));
    }
    if (edit.removed.rows > 0) parts.push(counted(own.rowsRemoved, edit.removed.rows));
    if (parts.length > 0)
      deps.toast(joinSentences(words.shell, parts), { label: words.shell.undo, run: deps.undo });
  }

  /** The lines of rules outside folder `id` that name a rule of it, which a removal of it empties. */
  function emptiedLines(script: ScriptDocument, id: FolderId): number {
    const inside = new Set(script.folders.find((folder) => folder.id === id)?.rules.map((rule) => rule.id));
    let count = 0;
    for (const rule of inside) {
      count += deps.index.usesOf(rule).filter((use) => use.where === 'line' && !inside.has(use.rule)).length;
    }
    return count;
  }

  // ---------- drawing ----------
  let readFrom: readonly unknown[] = [];
  function draw(force: boolean): void {
    const { editor } = model;
    const { script } = model.main;
    if (!force && readFrom[0] === editor && readFrom[1] === script && readFrom[2] === detailOpen) return;
    readFrom = [editor, script, detailOpen];
    const reading = readEnding(editor, script);
    heldIn(draft, reading.setting);
    select.show(reading, true);
    const byRules = reading.choice === 'ownRules';
    const all = script.folders.flatMap((folder) => folder.rules);
    // A rule that gives one player a win and another a defeat counts on both sides.
    const wins = all.filter((rule) => declaresVerdict(rule, 'won')).length;
    const defeats = all.filter((rule) => declaresVerdict(rule, 'lost')).length;
    write(
      rules,
      wins + defeats === 0
        ? said.none
        : formatMessage(said.counts, {
            wins: counted(said.wins, wins),
            defeats: counted(said.defeats, defeats),
          }),
    );
    setHidden(verdicts, !byRules);
    setHidden(show, wins + defeats === 0);
    const noWin = byRules && all.length > 0 && wins === 0;
    setHidden(mark, !noWin);
    const word = stateWord(reading);
    write(state, word);
    setHidden(state, word === '');
    write(toggleText, detailOpen ? own.less : own.more);
    setAttribute(toggle, 'aria-expanded', String(detailOpen));
    setHidden(detail, !detailOpen);
    if (detailOpen) drawDetail(reading, noWin);
  }

  /** Whether the choice writes a rule the map lacks while its players are there: an automatic write the
   *  author took back, which the detail offers again. */
  function unwritten(reading: EndingReading): boolean {
    return (
      model.editor.kind === 'scenario' &&
      reading.choice !== 'ownRules' &&
      !reading.waiting &&
      reading.written === 'none'
    );
  }
  /** The word beside the select: what the map waits for, or what the game does on a map with a lobby
   *  where it differs from what the choice's name says. */
  function stateWord(reading: EndingReading): string {
    if (reading.waiting) return own.waiting;
    if (unwritten(reading)) return own.unwritten;
    const { script } = model.main;
    if (model.editor.kind !== 'skirmish' || script.lobby === undefined) return '';
    const lastStanding = endsByLastStanding(script);
    if (reading.choice === 'eliminate' && !lastStanding) return own.byRules;
    if (reading.choice === 'ownRules' && lastStanding) return own.byLastStanding;
    return '';
  }

  function drawDetail(reading: EndingReading, noWin: boolean): void {
    const { editor } = model;
    const { script } = model.main;
    const skirmish = editor.kind === 'skirmish';
    const seats = endingSeats(script);
    const human = seats === null ? '' : seat(seats.human);
    const entry = entryOf(reading.choice);
    const goodsText = draft.goods
      .map(({ slug, amount: count }) =>
        formatMessage(own.detail.goodsItem, {
          amount: count,
          good: deps.goods.find((choice) => choice.slug === slug)?.name ?? deps.names.content('good', slug),
        }),
      )
      .join(words.shell.listJoiner);
    // On a map with a lobby the game decides by its goal table, as it reads the rules.
    const lobby = script.lobby !== undefined;
    const lastStanding = endsByLastStanding(script);
    const lines: Record<EndingEntry, string> = {
      eliminate: skirmish
        ? lobby && !lastStanding
          ? own.detail.verdictRules
          : own.detail.lastStanding
        : formatMessage(own.detail.rivals, {
            human,
            rivals: (seats?.rivals ?? []).map(seat).join(words.shell.listJoiner),
          }),
      goods: formatMessage(skirmish ? own.detail.goodsRow : own.detail.goodsRule, {
        human,
        goods: goodsText,
      }),
      people: formatMessage(skirmish ? own.detail.peopleRow : own.detail.peopleRule, {
        human,
        people: peopleText(draft.people, draft.amount),
      }),
      timeLimit: formatMessage(draft.outcome === 'won' ? own.detail.timeWon : own.detail.timeLost, {
        human,
        time: duration(draft.seconds, deps.context),
      }),
      ownRules: lobby && lastStanding ? own.detail.noVerdictRules : own.detail.ownRules,
    };
    write(
      sentence,
      reading.waiting
        ? formatMessage(own.detail.waits, { choice: choiceName(reading.choice) })
        : lines[entry],
    );
    setHidden(openPlayers, !reading.waiting);
    setHidden(writeNow, !unwritten(reading));
    const visible: Record<keyof typeof shown, boolean> = {
      amount: entry === 'people',
      goods: entry === 'goods',
      people: entry === 'people',
      time: entry === 'timeLimit',
      outcome: entry === 'timeLimit',
    };
    for (const [name, each] of Object.entries(shown) as [
      keyof typeof shown,
      (typeof shown)[keyof typeof shown],
    ][]) {
      setHidden(each.element, !visible[name]);
      if (visible[name]) each.control.show(reading, true);
    }
    const said: string[] = [];
    const folder = folderLabel(editor.ending.folder);
    if (reading.written === 'edited')
      said.push(folder === null ? own.detail.editedRows : formatMessage(own.detail.edited, { folder }));
    else if (folder !== null && !skirmish) said.push(formatMessage(own.detail.written, { folder }));
    if (unwritten(reading)) said.push(own.detail.unwritten);
    // „Pokonanie rywali” names the lowest human seat alone; every other seat in use that is not its ally
    // at the start is a rival to see out, other human seats among them.
    const others = (seats?.rivals ?? []).filter((rival) =>
      script.seats.some((row) => row.seat === rival && row.control === 'human'),
    );
    if (!skirmish && seats !== null && entry === 'eliminate') {
      if (others.length > 0)
        said.push(
          formatMessage(own.detail.otherHumans, {
            human,
            others: others.map(seat).join(words.shell.listJoiner),
          }),
        );
      if (seats.allies.length > 0)
        said.push(
          formatMessage(own.detail.allies, {
            human,
            allies: seats.allies.map(seat).join(words.shell.listJoiner),
          }),
        );
    }
    if (noWin) said.push(own.noWin);
    notes.replaceChildren(...said.map((text) => noteLine(text)));
  }

  return {
    element: root,
    update: () => draw(false),
    opened() {
      const reading = readEnding(model.editor, model.main.script);
      const { choice } = reading;
      const writesRule = model.editor.kind === 'scenario' && choice !== 'ownRules';
      if (!writesRule || reading.waiting) return;
      if (reading.written !== 'none' && reading.written !== 'outdated') return;
      // The author took the last automatic write back: the line offers it, nothing writes it again.
      if (autoWrote === model.editor) return;
      const before = model.editor;
      const edit = setEnding(
        model.editor,
        model.main.script,
        reading.setting ?? settingOf(entryOf(choice), draft),
        choiceName(choice),
      );
      if (edit.refused !== null || (edit.script === model.main.script && edit.editor === model.editor))
        return;
      commitEndingEdit(model, deps.history, edit);
      autoWrote = before;
      draw(false);
      const folder = folderLabel(model.editor.ending.folder) ?? '';
      deps.toast(reading.written === 'none' ? formatMessage(own.pending, { folder }) : own.pendingAgain, {
        label: words.shell.undo,
        run: deps.undo,
      });
    },
  };
}

/** The bounds of a pick of a number or a time. */
function boundsOf(pick: ReturnType<typeof slotPick>): { readonly min: number; readonly max: number } {
  if (pick.kind === 'number' || pick.kind === 'time') return { min: pick.min, max: pick.max };
  throw new Error('rules: an ending counts with a number or a time');
}
