import type { History } from '@open-northland/editor/history';
import type { EditorDocument, MapModel } from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  commitEndingEdit,
  declaresVerdict,
  defaultMainBuildings,
  type EditedEnding,
  type Ending,
  type EndingEdit,
  type EndingNames,
  type EndingReading,
  type EndingSetting,
  endsByLastStanding,
  mainBuildingSeats,
  readEnding,
  type SentenceContext,
  setEnding,
  writesRules,
} from '@open-northland/editor/rules';
import { countText, formatMessage } from '@open-northland/i18n';
import { type FolderId, listedForMultiplayer } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { DropdownChoice } from '@open-northland/ui/parts/dropdown';
import { openEditorDialog } from '../../../controls/dialog.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { ToastActions } from '../../../controls/toast.js';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import type { GuardedMap } from '../../../marks/rule-marks.js';
import type { ContentChoice } from '../../../reading/choices.js';
import type { MapNames } from '../../../reading/names.js';
import { folderName } from '../../../reading/names.js';
import { paintMark } from '../../../shell/marks.js';
import { selectControl } from '../form/fields.js';
import { DELETE_DIALOG_WIDTH } from '../list/delete-dialog.js';
import { endingRefusalText } from '../refusal.js';
import {
  type EndingEntry,
  endingName,
  entryNamed,
  entryOf,
  freshDraft,
  heldIn,
  OFFERED,
  settingOf,
  unwritten,
} from './choices.js';
import { createEndingDetail } from './detail.js';

const WARNING_SIGN = '!';

export interface EndingLineDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly names: MapNames;
  /** What a sentence's time reads with. */
  readonly context: SentenceContext;
  /** The goods a goods ending may count, by name. */
  readonly goods: readonly ContentChoice[];
  /** Which building is a headquarters, a seat's main building where the author picked none. */
  readonly isHeadquarters: HeadquartersTest;
  /** The map a main building is picked on. */
  readonly map: GuardedMap;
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
  const quoted = (text: string): string => formatMessage(words.rules.vocabulary.values.quoted, { text });
  const draft = freshDraft(deps.goods);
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
      if (entry === undefined) return;
      if (entry === 'mainBuilding') withDefaults();
      choose(settingOf(entry, draft));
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

  const detail = createEndingDetail({
    words,
    model,
    names: deps.names,
    context: deps.context,
    goods: deps.goods,
    map: deps.map,
    toast: (text) => deps.toast(text),
    draft,
    rewrite: () => choose(settingOf(entryOf(readEnding(model.editor, model.main.script).choice), draft)),
    writeNow() {
      const reading = readEnding(model.editor, model.main.script);
      apply(reading.setting ?? fresh(reading.choice));
    },
    openPlayers: deps.openPlayers,
    folderLabel,
  });
  toggle.setAttribute('aria-controls', detail.element.id);
  root.append(head, choiceNote.element, verdicts, detail.element);
  choiceNote.clearsOnLeaving(root);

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
  /** The names a choice writes: its folder's, the select's with the count of people told apart, and a
   *  main building's new group's. */
  function choiceNames(choice: Ending): EndingNames {
    return {
      folder: endingName(names, choice, model.editor.kind),
      group: (seat) => formatMessage(own.fields.group, { seat: deps.names.seatText(seat) }),
    };
  }
  /** The draft's main buildings, each seat without one given its first headquarters. */
  function withDefaults(): void {
    const seats = mainBuildingSeats(model.editor.kind, model.main.script);
    if (seats !== null)
      draft.buildings = defaultMainBuildings(model.main.script, seats, deps.isHeadquarters, draft.buildings);
  }
  /** What an automatic write of `reading` writes: its setting, a main building ending's seats it was
   *  not written for given their first headquarters; the draft's where nothing written holds one. */
  function rewritten(reading: EndingReading): EndingSetting {
    const { setting } = reading;
    const seats = mainBuildingSeats(model.editor.kind, model.main.script);
    if (setting?.choice !== 'mainBuilding' || seats === null) return setting ?? fresh(reading.choice);
    const { script } = model.main;
    const decided = model.editor.ending.seats;
    const buildings = defaultMainBuildings(script, seats, deps.isHeadquarters, setting.buildings, decided);
    return { choice: setting.choice, buildings };
  }
  /** The setting of `choice` where nothing written holds one: the draft's numbers, its main buildings
   *  given defaults. */
  function fresh(choice: Ending): EndingSetting {
    if (choice === 'mainBuilding') withDefaults();
    return settingOf(entryOf(choice), draft);
  }
  function folderLabel(id: FolderId | undefined): string | null {
    const at = model.main.script.folders.findIndex((folder) => folder.id === id);
    const folder = model.main.script.folders[at];
    if (folder === undefined) return null;
    return quoted(folderName(words.rules.list, folder.label, at));
  }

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
    const goneName = folderLabel(editor.ending.folder);
    const edit = setEnding(editor, script, setting, choiceNames(setting.choice), edited);
    if (edit.refused !== null) {
      choiceNote.say(endingRefusalText(words, edit.refused));
      draw(true);
      return;
    }
    commitEndingEdit(model, deps.history, edit);
    detailOpen = true;
    draw(false);
    const parts: string[] = [];
    if (edit.removed.folder !== null && goneName !== null)
      parts.push(formatMessage(own.removed, { folder: goneName }));
    parts.push(...sideEffects(edit));
    if (parts.length > 0)
      deps.toast(joinSentences(words.shell, parts), { label: words.shell.undo, run: deps.undo });
  }

  /** What an ending edit did beside its rules: lines of other rules it emptied, goal table rows it took
   *  away, buildings it moved. */
  function sideEffects(edit: EndingEdit): string[] {
    const { lines, rows, folder } = edit.removed;
    const said: string[] = [];
    if (lines > 0) said.push(countText(folder === null ? own.emptiedRules : own.emptied, lines));
    if (rows > 0) said.push(countText(own.rowsRemoved, rows));
    if (edit.moved.length > 0) said.push(countText(own.moved, edit.moved.length));
    return said;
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
            wins: countText(said.wins, wins),
            defeats: countText(said.defeats, defeats),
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
    setHidden(detail.element, !detailOpen);
    if (detailOpen) detail.show(reading, noWin);
  }

  /** The word beside the select: what the map waits for, or what the game does on a map listed for multiplayer
   *  where it differs from what the choice's name says. */
  function stateWord(reading: EndingReading): string {
    if (reading.waiting) return own.waiting;
    if (unwritten(model.editor.kind, reading)) return own.unwritten;
    const { script } = model.main;
    if (model.editor.kind !== 'skirmish' || !listedForMultiplayer(model.meta.listing.types)) return '';
    const lastStanding = endsByLastStanding(script);
    // „Główny budynek” loses seats; on a multiplayer map the last one standing names the winners.
    const seesOut = reading.choice === 'eliminate' || reading.choice === 'mainBuilding';
    if (seesOut && !lastStanding) return own.byRules;
    if (reading.choice === 'ownRules' && lastStanding) return own.byLastStanding;
    return '';
  }

  return {
    element: root,
    update: () => draw(false),
    opened() {
      const reading = readEnding(model.editor, model.main.script);
      const { choice } = reading;
      if (!writesRules(model.editor.kind, choice) || reading.waiting) return;
      if (reading.written !== 'none' && reading.written !== 'outdated') return;
      // The author took the last automatic write back: the line offers it, nothing writes it again.
      if (autoWrote === model.editor) return;
      const before = model.editor;
      const edit = setEnding(model.editor, model.main.script, rewritten(reading), choiceNames(choice));
      if (edit.refused !== null || (edit.script === model.main.script && edit.editor === model.editor))
        return;
      commitEndingEdit(model, deps.history, edit);
      autoWrote = before;
      draw(false);
      const folder = folderLabel(model.editor.ending.folder) ?? '';
      const again = choice === 'mainBuilding' ? own.pendingAgainBuildings : own.pendingAgain;
      const said = [reading.written === 'none' ? formatMessage(own.pending, { folder }) : again];
      said.push(...sideEffects(edit));
      deps.toast(joinSentences(words.shell, said), { label: words.shell.undo, run: deps.undo });
    },
  };
}
