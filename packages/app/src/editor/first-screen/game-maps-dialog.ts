import { countText, formatMessage } from '@open-northland/i18n';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { openEditorDialog } from '../controls/dialog.js';
import { createSearchField } from '../controls/search-field.js';
import { shownMapText } from '../shell/map-text.js';
import { foundRows, type GameMapRow } from './game-map-rows.js';

/** Design px, an editor design value. */
const DIALOG_WIDTH = 1040;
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
const rowName = (row: GameMapRow): string => (row.name === null ? row.id : shownMapText(row.name));

/** What a row says under its name: the kind, a campaign mission, the players. */
function rowLine(row: GameMapRow, words: EditorMessages): string {
  const own = words.first.gameMaps;
  const players = countText(own.players, row.players);
  const campaign = row.group === 'free' ? [] : [own.campaign];
  return [words.library.kind[row.kind], ...campaign, players].join(LINE_JOINER);
}

/**
 * „Otwórz kopię mapy z gry”: the game's maps by name with a search that folds case and diacritics, each
 * with „Otwórz kopię”, and beside the list the preview, description and „Otwórz kopię” of the row under
 * the pointer or the keyboard. The search field holds the keyboard when it opens; Tab walks the rows'
 * buttons.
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
  const pane = element('aside', 'editor-first__preview');
  const frame = element('div', 'editor-first__previewframe');
  const picture = element('img', '');
  picture.alt = '';
  frame.append(picture);
  const paneName = element('b', 'editor-maptext');
  const paneLine = element('span', 'editor-first__previewline');
  const paneText = element('p', 'editor-first__previewtext');
  const paneOpen = button('on-button on-button--primary');
  write(paneOpen, own.open);
  pane.append(frame, paneName, paneLine, paneText, paneOpen);
  setHidden(pane, true);
  const columns = element('div', 'editor-first__mapscolumns');
  columns.append(list, pane);
  dialog.body.append(search.element, columns);
  search.input.focus();

  const openCopy = (row: GameMapRow): void => {
    dialog.close();
    deps.open(row.id);
  };
  const items = new Map<GameMapRow, HTMLElement>();
  const rowOf = new WeakMap<Element, GameMapRow>();
  /** The row the pane shows; null while the list is empty. */
  let previewed: GameMapRow | null = null;
  const preview = (row: GameMapRow | null): void => {
    if (previewed !== null) items.get(previewed)?.removeAttribute('aria-current');
    previewed = row;
    setHidden(pane, row === null);
    if (row === null) return;
    items.get(row)?.setAttribute('aria-current', 'true');
    setHidden(picture, row.previewUrl === null);
    if (row.previewUrl !== null && picture.getAttribute('src') !== row.previewUrl)
      picture.src = row.previewUrl;
    write(paneName, rowName(row));
    write(paneLine, rowLine(row, words));
    write(paneText, row.description === null ? '' : shownMapText(row.description, { lineBreaks: true }));
    setTip(paneOpen, formatMessage(own.openTip, { name: rowName(row) }));
  };
  paneOpen.addEventListener('click', () => {
    if (previewed !== null) openCopy(previewed);
  });
  const previewUnder = (event: Event): void => {
    const item = event.target instanceof Element ? event.target.closest('.editor-first__map') : null;
    const row = item === null ? undefined : rowOf.get(item);
    if (row !== undefined && row !== previewed) preview(row);
  };
  list.addEventListener('pointerover', previewUnder);
  list.addEventListener('focusin', previewUnder);

  const rowElement = (row: GameMapRow): HTMLElement => {
    const item = element('li', 'editor-first__map');
    const text = element('div', 'editor-first__maptext');
    const name = element('b', 'editor-maptext');
    write(name, rowName(row));
    const line = element('span', '');
    write(line, rowLine(row, words));
    text.append(name, line);
    const open = button('on-button');
    write(open, own.open);
    setTip(open, formatMessage(own.openTip, { name: rowName(row) }));
    open.dataset.mapId = row.id;
    open.addEventListener('click', () => openCopy(row));
    item.append(text, open);
    items.set(row, item);
    rowOf.set(item, row);
    return item;
  };
  const note = (text: string): HTMLElement => {
    const line = element('li', 'editor-note');
    write(line, text);
    return line;
  };
  function draw(): void {
    if (rows === undefined) return;
    items.clear();
    if (rows === null) {
      list.replaceChildren(note(own.unavailable));
      preview(null);
      return;
    }
    const shown = foundRows(rows, search.input.value);
    list.replaceChildren(...(shown.length === 0 ? [note(own.none)] : shown.map(rowElement)));
    // The pane keeps the row it showed while a search still lists it, else takes the first.
    preview(previewed !== null && shown.includes(previewed) ? previewed : (shown[0] ?? null));
  }
  void deps.rows.then((read) => {
    rows = read;
    draw();
  });
  return dialog;
}
