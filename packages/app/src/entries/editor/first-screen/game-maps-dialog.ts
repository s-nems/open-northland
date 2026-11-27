import { button, element, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../i18n/index.js';
import { openEditorDialog } from '../shell/dialog.js';
import { shownMapText } from '../shell/map-text.js';
import { createSearchField } from '../shell/search-field.js';
import { foundRows, type GameMapRow } from './game-map-rows.js';

/** Design px, an editor design value. */
const DIALOG_WIDTH = 760;
const LINE_JOINER = ' · ';

export interface GameMapsDialogDeps {
  readonly words: EditorMessages;
  /** The interface scale of the plane under it, which the dialog's own plane takes. */
  readonly scale: number;
  /** The game's maps; null where their list could not be read. */
  readonly rows: Promise<readonly GameMapRow[] | null>;
  /** The map chosen to open as a copy; the dialog has closed. */
  readonly open: (mapId: string) => void;
  readonly closed: () => void;
}

/** A row's name, or its id where the map has none. */
export const rowName = (row: GameMapRow): string => (row.name === null ? row.id : shownMapText(row.name));

/** What a row says under its name: the kind, a campaign mission, the players. */
export function rowLine(row: GameMapRow, words: EditorMessages): string {
  const own = words.first.gameMaps;
  const players = formatMessage(pluralForm(row.players, own.players, bcp47Tag()), { count: row.players });
  return [words.library.kind[row.kind], ...(row.campaign ? [own.campaign] : []), players].join(LINE_JOINER);
}

/**
 * „Otwórz kopię mapy z gry”: the game's maps with a search by name that folds case and diacritics, the
 * starter maps first and marked „dobra na początek”, each with „Otwórz kopię”. The search field holds
 * the keyboard when it opens; Tab walks the rows' buttons.
 */
export function openGameMapsDialog(deps: GameMapsDialogDeps): { close(): void } {
  const { words } = deps;
  const own = words.first.gameMaps;
  /** Undefined while the list is read, null where it could not be. */
  let rows: readonly GameMapRow[] | null | undefined;
  const dialog = openEditorDialog({
    title: own.title,
    subtitle: own.subtitle,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: own.close,
    closed: deps.closed,
  });
  dialog.element.classList.add('editor-first__mapsdialog');
  const search = createSearchField(own.search, 'editor-first__search', () => draw());
  const list = element('ul', 'editor-first__maps');
  dialog.body.append(search.element, list);
  search.input.focus();

  const rowElement = (row: GameMapRow): HTMLElement => {
    const item = element('li', 'editor-first__map');
    const text = element('div', 'editor-first__maptext');
    const name = element('b', 'editor-maptext');
    write(name, rowName(row));
    const line = element('span', '');
    write(line, rowLine(row, words));
    text.append(name, line);
    item.append(text);
    if (row.starter) {
      const tag = element('em', 'editor-first__starter');
      write(tag, words.first.copy.starter);
      item.append(tag);
    }
    const open = button('on-button');
    write(open, own.open);
    setTip(open, formatMessage(own.openTip, { name: rowName(row) }));
    open.dataset.mapId = row.id;
    open.addEventListener('click', () => {
      dialog.close();
      deps.open(row.id);
    });
    item.append(open);
    return item;
  };
  const note = (text: string): HTMLElement => {
    const line = element('li', 'editor-note');
    write(line, text);
    return line;
  };
  function draw(): void {
    if (rows === undefined) return;
    if (rows === null) {
      list.replaceChildren(note(own.unavailable));
      return;
    }
    const shown = foundRows(rows, search.input.value);
    list.replaceChildren(...(shown.length === 0 ? [note(own.none)] : shown.map(rowElement)));
  }
  void deps.rows.then((read) => {
    rows = read;
    draw();
  });
  return dialog;
}
