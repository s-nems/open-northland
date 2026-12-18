import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { MapKind, SeatControl } from '@open-northland/editor/players';
import { changeKind, commitKindChange, type KindChange } from '@open-northland/editor/texts';
import { bcp47Tag, countText, formatMessage, messages } from '@open-northland/i18n';
import type { FolderId, ScriptDocument } from '@open-northland/map-format';
import { element, setDisabled, write } from '@open-northland/ui/parts/dom';
import { type EditorDialog, openEditorDialog } from '../../controls/dialog.js';
import { noteLine } from '../../controls/note.js';
import type { EditorMessages } from '../../i18n/index.js';
import { folderName } from '../../reading/names.js';
import { seatNaming, seatText } from '../../shell/seat-ink.js';
import { controlName } from '../../units/names.js';
import { endingName } from '../rules/ending/choices.js';
import { endingRefusalText } from '../rules/refusal.js';

/** Design px, an editor design value. */
const DIALOG_WIDTH = 600;
const SEAT_JOINER = ', ';

/** What the dialog lists: what the change writes, and what it leaves. */
export interface KindChangeLines {
  readonly changes: readonly string[];
  readonly stays: readonly string[];
}

/** A folder of `script` as the rules list names it. */
function folderOf(script: ScriptDocument, id: FolderId, words: EditorMessages): string {
  const at = script.folders.findIndex((folder) => folder.id === id);
  return folderName(words.rules.list, script.folders[at]?.label, at);
}

/**
 * The sentences of „Zmienić rodzaj mapy na: …?”, from `change` made of `model`'s
 * documents: the lists and the room settings, each control that turns over with the players it goes
 * to, the stances and locks, and what becomes of the ending; then what stays, with the map's counts.
 */
export function kindChangeLines(change: KindChange, model: MapModel, words: EditorMessages): KindChangeLines {
  const own = words.texts.map.kindDialog;
  const tag = bcp47Tag();
  const lists = messages().mainMenu.mapSelect.filters;
  const scenario = change.kind === 'scenario';
  const changes: string[] = [formatMessage(scenario ? own.listsScenario : own.listsSkirmish, lists)];
  if (scenario) {
    changes.push(own.lobbyGone);
    if (change.fixedColors) changes.push(own.fixedColoursGone);
    if (change.victoryRows > 0) changes.push(countText(own.goalsGone, change.victoryRows, tag));
  }
  const names = { script: change.script, texts: model.main.texts, language: model.meta.language };
  const seatOf = (seat: number): string => seatText(words.shell, seat, seatNaming(names, seat));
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
    changes.push(countText(scenario ? own.stancesScenario : own.stancesSkirmish, change.stances, tag));
  else if (scenario) changes.push(own.grid);
  if (change.relationFlags > 0) changes.push(countText(own.locksGone, change.relationFlags, tag));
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
    lines.push(formatMessage(own.endingRemoved, { folder: folderOf(change.base, removed, words) }));
  if (kept !== null)
    lines.push(formatMessage(own.endingKept, { folder: folderOf(change.base, kept, words) }));
  const written = change.editor.ending.folder;
  if (written !== undefined && change.base.folders.every((folder) => folder.id !== written))
    lines.push(formatMessage(own.endingRule, { folder: folderOf(change.script, written, words) }));
  const rows = (script: ScriptDocument) =>
    script.victory.filter((goal) => goal.kind === 'goods' || goal.kind === 'inhabitants').length;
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
  const names = { script: model.main.script, texts: model.main.texts, language: model.meta.language };
  const change = changeKind(model.meta, model.editor, model.main.script, deps.kind, (choice) => ({
    folder: endingName(words.players.ending.choices, choice, deps.kind),
    group: (seat) =>
      formatMessage(words.rules.ending.fields.group, {
        seat: seatText(words.shell, seat, seatNaming(names, seat)),
      }),
  }));
  const dialog = openEditorDialog({
    title: formatMessage(own.title, { kind: kindName }),
    width: DIALOG_WIDTH,
    scale: deps.scale,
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
  if (change.refused !== null) {
    setDisabled(dialog.primary, true);
    dialog.body.append(noteLine(endingRefusalText(words, change.refused)));
    return dialog;
  }
  const lines = kindChangeLines(change, model, words);
  dialog.body.append(
    ...section(own.changes, lines.changes),
    ...section(own.stays, lines.stays),
    noteLine(own.undo),
  );
  return dialog;
}
