import type { FolderId, ScriptDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { EditorDocument, MapModel } from '@open-northland/editor/model';
import {
  commitEndingEdit,
  type EditedEnding,
  type Ending,
  type EndingReading,
  type EndingSetting,
  endsByLastStanding,
  readEnding,
  type ScriptIndex,
  type SentenceContext,
  setEnding,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../../hud/dom/parts/dropdown.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import {
  bcp47Tag,
  formatMessage,
  messages,
  type PluralForms,
  pluralForm,
} from '../../../../../i18n/index.js';
import { openEditorDialog } from '../../../shell/dialog.js';
import { paintMark } from '../../../shell/marks.js';
import { createNote } from '../../../shell/note.js';
import type { ToastActions } from '../../../shell/toast.js';
import type { ContentChoice } from '../addons/choices.js';
import { selectControl } from '../addons/fields.js';
import { DELETE_DIALOG_WIDTH } from '../delete-dialog.js';
import { noteLine } from '../listing.js';
import type { MapNames } from '../names.js';
import { declaresVerdict } from '../query.js';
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
  const tag = (): string => bcp47Tag();
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, tag()), { count });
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

  const detail = createEndingDetail({
    words,
    model,
    names: deps.names,
    context: deps.context,
    goods: deps.goods,
    draft,
    rewrite: () => choose(settingOf(entryOf(readEnding(model.editor, model.main.script).choice), draft)),
    writeNow() {
      const reading = readEnding(model.editor, model.main.script);
      apply(reading.setting ?? settingOf(entryOf(reading.choice), draft));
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
  /** The name a choice gives its folder: the select's, the count of people told apart. */
  function choiceName(choice: Ending): string {
    return endingName(names, choice, model.editor.kind);
  }
  function folderLabel(id: FolderId | undefined): string | null {
    const at = model.main.script.folders.findIndex((folder) => folder.id === id);
    const folder = model.main.script.folders[at];
    if (folder === undefined) return null;
    return quoted(folder.label ?? formatMessage(words.rules.list.folderName, { number: at + 1 }));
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
    setHidden(detail.element, !detailOpen);
    if (detailOpen) detail.show(reading, noWin);
  }

  /** The word beside the select: what the map waits for, or what the game does on a map with a lobby
   *  where it differs from what the choice's name says. */
  function stateWord(reading: EndingReading): string {
    if (reading.waiting) return own.waiting;
    if (unwritten(model.editor.kind, reading)) return own.unwritten;
    const { script } = model.main;
    if (model.editor.kind !== 'skirmish' || script.lobby === undefined) return '';
    const lastStanding = endsByLastStanding(script);
    if (reading.choice === 'eliminate' && !lastStanding) return own.byRules;
    if (reading.choice === 'ownRules' && lastStanding) return own.byLastStanding;
    return '';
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
