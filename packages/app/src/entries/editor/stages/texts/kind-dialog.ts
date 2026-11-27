import type { FolderId, ScriptDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { MapKind, SeatControl } from '@open-northland/editor/players';
import { changeKind, commitKindChange, type KindChange } from '@open-northland/editor/texts';
import { element, isDisabled, setDisabled, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { type EditorDialog, openEditorDialog } from '../../shell/dialog.js';
import { shownMapText } from '../../shell/map-text.js';
import { controlName } from '../players/seat-row.js';
import { seatName } from '../players/view.js';
import { endingName } from '../rules/ending-line.js';

/** Design px, an editor design value. */
const DIALOG_WIDTH = 600;
const SEAT_JOINER = ', ';

/** What the dialog lists: what the change writes, and what it leaves. */
export interface KindChangeLines {
  readonly changes: readonly string[];
  readonly stays: readonly string[];
}

/** A folder of `script` as the rules list names it: its label, or its place among the folders. */
function folderName(script: ScriptDocument, id: FolderId, words: EditorMessages): string {
  const at = script.folders.findIndex((folder) => folder.id === id);
  const label = script.folders[at]?.label;
  return label === undefined
    ? formatMessage(words.rules.list.folderName, { number: at + 1 })
    : shownMapText(label);
}

/**
 * The sentences of „Zmienić rodzaj mapy na: …?” (UI.md "Tab „Mapa”"), from `change` made of `model`'s
 * documents: the lists and the room settings, each control that turns over with the players it goes
 * to, the stances and locks, and what becomes of the ending; then what stays, with the map's counts.
 */
export function kindChangeLines(change: KindChange, model: MapModel, words: EditorMessages): KindChangeLines {
  const own = words.texts.map.kindDialog;
  const tag = bcp47Tag();
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, tag), { count });
  const lists = messages().mainMenu.mapSelect.filters;
  const scenario = change.kind === 'scenario';
  const changes: string[] = [formatMessage(scenario ? own.listsScenario : own.listsSkirmish, lists)];
  if (scenario) {
    changes.push(own.lobbyGone);
    if (change.fixedColours) changes.push(own.fixedColoursGone);
    if (change.goals > 0) changes.push(counted(own.goalsGone, change.goals));
  }
  const seatOf = (seat: number): string => {
    const entry = change.script.seats.find((row) => row.seat === seat);
    const view = { strings: model.main.strings, language: model.meta.language };
    return formatMessage(words.shell.seat, { seat, name: entry === undefined ? '' : seatName(view, entry) });
  };
  const turnedTo = new Map<SeatControl, number[]>();
  for (const turn of change.controls) turnedTo.set(turn.to, [...(turnedTo.get(turn.to) ?? []), turn.seat]);
  for (const [control, seats] of turnedTo) {
    // A seat that keeps its plan reads „AI mapy”, which says why.
    const named = (seat: number): string =>
      control === 'mapAi' ? formatMessage(own.hasPlan, { seat: seatOf(seat) }) : seatOf(seat);
    changes.push(
      formatMessage(own.control, {
        control: controlName({ words }, control),
        seats: seats.map(named).join(SEAT_JOINER),
      }),
    );
  }
  // Going back through the control turns only a person's seat over again, never the computer's.
  if (change.controls.some((turn) => turn.to === 'computer' || turn.to === 'mapAi'))
    changes.push(
      formatMessage(own.backKeeps, {
        kind: words.first.newMap.kinds[scenario ? 'skirmish' : 'scenario'].name,
      }),
    );
  if (change.stances > 0)
    changes.push(counted(scenario ? own.stancesScenario : own.stancesSkirmish, change.stances));
  else if (scenario) changes.push(own.grid);
  if (change.locks > 0) changes.push(counted(own.locksGone, change.locks));
  changes.push(...endingLines(change, words));
  // The rules that stay are the map's own, without the ending's folder that goes.
  const rules = change.base.folders
    .filter((folder) => folder.id !== change.ending.removed)
    .reduce((sum, folder) => sum + folder.rules.length, 0);
  const pages = [model.main, ...model.subMaps.values()].reduce(
    (sum, scope) => sum + scope.briefing.pages.length,
    0,
  );
  const lobby = messages().mainMenu.lobby;
  return {
    changes,
    stays: [
      formatMessage(own.staysAll, { rules, pages, files: model.meta.assets.length }),
      formatMessage(own.staysControls, {
        computer: lobby.vacantComputer,
        mapAi: lobby.vacantMapAi,
        closed: words.players.controls.closed,
      }),
    ],
  };
}

/** What becomes of the ending: its new name, the rule or row the editor writes or waits to write, and
 *  the folder of ending rules that goes or stays. */
function endingLines(change: KindChange, words: EditorMessages): string[] {
  const own = words.texts.map.kindDialog;
  const names = words.players.ending.choices;
  const before: MapKind = change.kind === 'scenario' ? 'skirmish' : 'scenario';
  const lines: string[] = [];
  const from = endingName(names, change.ending.from, before);
  const to = endingName(names, change.ending.to, change.kind);
  if (from !== to)
    lines.push(formatMessage(change.ending.numbersLost ? own.endingNumbersLost : own.ending, { from, to }));
  const { removed, kept, waiting } = change.ending;
  if (removed !== null)
    lines.push(formatMessage(own.endingRemoved, { folder: folderName(change.base, removed, words) }));
  if (kept !== null)
    lines.push(formatMessage(own.endingKept, { folder: folderName(change.base, kept, words) }));
  const written = change.meta.ending.folder;
  if (written !== undefined && change.base.folders.every((folder) => folder.id !== written))
    lines.push(formatMessage(own.endingRule, { folder: folderName(change.script, written, words) }));
  const rows = (script: ScriptDocument) =>
    (script.goals ?? []).filter((goal) => goal.kind === 'goods' || goal.kind === 'inhabitants').length;
  if (rows(change.script) > rows(change.base)) lines.push(own.endingRow);
  if (waiting) lines.push(own.endingWaits);
  return lines;
}

export interface KindDialogDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly kind: MapKind;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly closed: () => void;
}

/**
 * „Zmienić rodzaj mapy na: …?”: what the change writes and what stays, computed from the map, then
 * „Zmień na: …”, which commits it as one undo step. A change whose ending finds no id left is refused,
 * its button held and the reason said. The dialog opens on „Anuluj”, so Enter changes nothing.
 */
export function openKindDialog(deps: KindDialogDeps): EditorDialog {
  const { words, model } = deps;
  const own = words.texts.map.kindDialog;
  const kindName = words.first.newMap.kinds[deps.kind].name;
  const change = changeKind(model.meta, model.main.script, deps.kind, (choice) =>
    endingName(words.players.ending.choices, choice, deps.kind),
  );
  const dialog = openEditorDialog({
    title: formatMessage(own.title, { kind: kindName }),
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: () => {
      stop();
      deps.closed();
    },
    actions: {
      cancel: own.cancel,
      primary: {
        label: formatMessage(own.confirm, { kind: kindName }),
        run: () => commitKindChange(model, deps.history, change),
      },
      startOn: 'cancel',
    },
  });
  // The lists tell the map as it stands; any change of it makes them stale.
  const stop = model.listen(() => dialog.close());
  const section = (title: string, lines: readonly string[]): HTMLElement[] => {
    const heading = element('h3', 'editor-texts__kindhead');
    write(heading, title);
    const list = element('ul', 'editor-texts__kindlist');
    for (const line of lines) {
      const item = element('li', '');
      write(item, line);
      list.append(item);
    }
    return [heading, list];
  };
  const note = element('p', 'editor-note');
  if (change.refused !== null) {
    write(note, words.shell.noFreeId);
    setDisabled(dialog.primary, true);
    // A held button keeps the dialog open: its press does nothing.
    dialog.primary.addEventListener(
      'click',
      (event) => {
        if (!isDisabled(dialog.primary)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
    dialog.body.append(note);
    return dialog;
  }
  const lines = kindChangeLines(change, model, words);
  write(note, own.undo);
  dialog.body.append(...section(own.changes, lines.changes), ...section(own.stays, lines.stays), note);
  return dialog;
}
