import type { Language } from '@open-northland/data';
import {
  button,
  element,
  setAttribute,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { shownMapText } from '../../shell/map-text.js';
import type { TextRow } from './rows.js';

/** Design px of a row: the „Gdzie” link over the kind of text, an editor design value. */
const ROW_HEIGHT = 46;
/** Rows drawn beyond each edge of the view, in design px, so a scroll shows no gap before the next draw. */
const DRAWN_MARGIN_PX = 230;

/** A word after a cell's field, with its tooltip. */
export interface CellTag {
  readonly text: string;
  readonly tip: string;
}

/** A cell of a row: one language of its text. */
export interface CellView {
  readonly language: Language;
  readonly value: string;
  /** A text nothing names is read only, until it goes. */
  readonly editable: boolean;
  /** No translation where the required language has text: a gold edge and a placeholder. */
  readonly missing: boolean;
  readonly placeholder: string;
  /** Tags after the field, such as „do sprawdzenia”. */
  readonly tags: readonly CellTag[];
  readonly label: string;
  /** The longest text the editor offers here, or null for no bound of its own. */
  readonly maxLength: number | null;
}

/** What a row shows. */
export interface RowView {
  readonly where: string;
  /** The tooltip of „Gdzie” as a link; null where it leads nowhere. */
  readonly link: string | null;
  readonly kind: string;
  readonly cells: readonly CellView[];
  /** Offers „Usuń”. */
  readonly drop: boolean;
}

export interface TextTableEvents {
  describe(row: TextRow): RowView;
  commit(row: TextRow, language: Language, value: string): void;
  open(row: TextRow): void;
  drop(row: TextRow): void;
}

export interface TextTable {
  readonly element: HTMLElement;
  /** The column heads: „Gdzie”, the required language, the second one when shown; `actions` adds a
   *  column for „Usuń”. */
  setColumns(heads: readonly string[], actions: boolean): void;
  /** List `rows`, drawing the ones in view anew. */
  show(rows: readonly TextRow[]): void;
  /** Paint row `key` again from its view, a field that holds the focus excepted. */
  refresh(key: string): void;
  dispose(): void;
}

interface DrawnRow {
  readonly root: HTMLElement;
  readonly where: HTMLElement;
  readonly link: HTMLButtonElement;
  readonly label: HTMLElement;
  readonly kind: HTMLElement;
  readonly cells: HTMLElement[];
  readonly actions: HTMLElement;
  row: TextRow;
}

const NEXT_KEYS: ReadonlySet<string> = new Set(['Tab', 'Enter']);

/**
 * The table of „Teksty reguł” (UI.md "Tab „Teksty reguł”"): a row per text with „Gdzie”, the required
 * language and the second one, edited in place. Only the rows in view are in the document, at a fixed
 * height, so the largest table draws as fast as a short one; a row whose field holds the focus stays
 * while it is scrolled away, with what the author typed. A cell commits on blur or Enter; Tab and
 * Enter go down its column, Shift + Tab up, and Esc puts the stored text back and leaves the field.
 */
export function createTextTable(words: EditorMessages['texts']['table'], events: TextTableEvents): TextTable {
  const root = element('div', 'editor-texts__table');
  const head = element('div', 'editor-texts__head');
  head.setAttribute('aria-hidden', 'true');
  const scroller = element('div', 'editor-texts__scroll');
  const lines = element('div', 'editor-texts__rows');
  lines.setAttribute('role', 'list');
  lines.setAttribute('aria-label', words.listLabel);
  scroller.append(lines);
  root.append(head, scroller);
  setStyleVar(root, '--editor-texts-row', `${ROW_HEIGHT}px`);

  /** What each field showed of its stored text, which a browser may change on the way in (a line
   *  break leaves a single-line field): only what the author typed over it commits. */
  const shown = new WeakMap<HTMLInputElement, string>();
  const showValue = (field: HTMLInputElement, value: string): void => {
    field.value = value;
    shown.set(field, field.value);
  };
  let rows: readonly TextRow[] = [];
  let places = new Map<string, number>();
  const drawn = new Map<string, DrawnRow>();
  const rowOf = new WeakMap<Element, DrawnRow>();
  /** The row whose field holds the keyboard, kept while scrolled away. */
  let focusKey: string | null = null;
  let range: { readonly from: number; readonly to: number } | null = null;

  const paintCell = (cell: HTMLElement, view: CellView | undefined, row: TextRow): void => {
    setHidden(cell, view === undefined);
    if (view === undefined) return;
    cell.dataset.language = view.language;
    if (view.missing) cell.dataset.missing = '';
    else delete cell.dataset.missing;
    let field = cell.querySelector('input');
    let text = cell.querySelector<HTMLElement>('.editor-texts__gone');
    if (view.editable) {
      text?.remove();
      if (field === null) {
        field = quietTextField(element('input', 'editor-texts__cell'));
        cell.prepend(field);
      }
      // The column can show another language since the field was made; the field writes the one shown.
      const moved = field.dataset.language !== view.language;
      field.dataset.language = view.language;
      if (moved || document.activeElement !== field) showValue(field, view.value);
      field.placeholder = view.placeholder;
      setAttribute(field, 'aria-label', view.label);
      if (view.maxLength === null) field.removeAttribute('maxlength');
      else field.maxLength = view.maxLength;
    } else {
      field?.remove();
      if (text === null) {
        text = element('span', 'editor-texts__gone editor-maptext');
        cell.prepend(text);
      }
      write(text, shownMapText(view.value));
    }
    for (const old of cell.querySelectorAll('.editor-texts__stale')) old.remove();
    for (const { text: word, tip } of view.tags) {
      const tag = element('span', 'editor-texts__stale');
      write(tag, word);
      setTip(tag, tip);
      cell.append(tag);
    }
    cell.dataset.key = row.key;
  };

  const paint = (parts: DrawnRow): void => {
    const view = events.describe(parts.row);
    const linked = view.link !== null;
    setHidden(parts.link, !linked);
    setHidden(parts.label, linked);
    write(parts.link, linked ? view.where : '');
    write(parts.label, linked ? '' : view.where);
    setTip(parts.link, view.link ?? '');
    write(parts.kind, view.kind);
    parts.cells.forEach((cell, at) => {
      paintCell(cell, view.cells[at], parts.row);
    });
    setHidden(parts.actions, !view.drop);
    parts.root.dataset.skipped = String(parts.row.skipped);
  };

  const create = (row: TextRow): DrawnRow => {
    const line = element('div', 'editor-texts__row');
    line.setAttribute('role', 'listitem');
    const where = element('div', 'editor-texts__where');
    const link = button('editor-texts__link editor-maptext');
    link.addEventListener('click', () => {
      const own = drawnOf(line);
      if (own !== undefined) events.open(own.row);
    });
    const label = element('span', 'editor-texts__place editor-maptext');
    const kind = element('small', 'editor-texts__kind');
    where.append(link, label, kind);
    const cells = [element('div', 'editor-texts__cellbox'), element('div', 'editor-texts__cellbox')];
    const actions = element('div', 'editor-texts__actions');
    const drop = button('on-button');
    write(drop, words.drop);
    setTip(drop, words.dropTip);
    drop.addEventListener('click', () => {
      const own = drawnOf(line);
      if (own !== undefined) events.drop(own.row);
    });
    actions.append(drop);
    line.append(where, ...cells, actions);
    const parts: DrawnRow = { root: line, where, link, label, kind, cells, actions, row };
    rowOf.set(line, parts);
    paint(parts);
    return parts;
  };

  const drawnOf = (node: Element): DrawnRow | undefined => {
    const line = node.closest('.editor-texts__row');
    return line === null ? undefined : rowOf.get(line);
  };

  /** Draw the rows in view; `fresh` paints every drawn row again from its view. */
  const draw = (fresh: boolean): void => {
    const top = scroller.scrollTop;
    const from = Math.max(0, Math.floor((top - DRAWN_MARGIN_PX) / ROW_HEIGHT));
    const to = Math.min(rows.length, Math.ceil((top + scroller.clientHeight + DRAWN_MARGIN_PX) / ROW_HEIGHT));
    if (!fresh && range !== null && range.from === from && range.to === to) return;
    range = { from, to };
    const wanted = new Map<string, number>();
    for (let index = from; index < to; index++) {
      const row = rows[index];
      if (row !== undefined) wanted.set(row.key, index);
    }
    const kept = focusKey === null ? undefined : places.get(focusKey);
    if (focusKey !== null && kept !== undefined) wanted.set(focusKey, kept);
    for (const [key, parts] of drawn) {
      if (wanted.has(key)) continue;
      parts.root.remove();
      drawn.delete(key);
    }
    for (const [key, index] of wanted) {
      const row = rows[index];
      if (row === undefined) continue;
      let parts = drawn.get(key);
      if (parts === undefined) {
        parts = create(row);
        drawn.set(key, parts);
        lines.append(parts.root);
      } else if (fresh || parts.row !== row) {
        parts.row = row;
        paint(parts);
      }
      parts.root.style.top = `${index * ROW_HEIGHT}px`;
    }
    restTabStop();
  };

  /** One tab stop: the field that holds the keyboard, else the first field of the top row drawn. */
  const restTabStop = (): void => {
    const fields = [...lines.querySelectorAll<HTMLInputElement>('input')];
    const focused = fields.find((field) => field === document.activeElement);
    let resting = focused;
    if (resting === undefined) {
      let best = Number.POSITIVE_INFINITY;
      for (const field of fields) {
        const parts = drawnOf(field);
        const at = parts === undefined ? undefined : places.get(parts.row.key);
        if (at !== undefined && at < best) {
          best = at;
          resting = field;
        }
      }
    }
    for (const field of fields) field.tabIndex = field === resting ? 0 : -1;
  };

  /** Scroll so row `index` is wholly in view and draw it. */
  const bringIntoView = (index: number): void => {
    const top = index * ROW_HEIGHT;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + ROW_HEIGHT - scroller.clientHeight;
    draw(false);
  };

  /** Put the keyboard in the cell of `language` of row `index`; false where that row has none. */
  const focusCell = (index: number, language: string): boolean => {
    const row = rows[index];
    if (row === undefined) return false;
    focusKey = row.key;
    bringIntoView(index);
    const field = drawn
      .get(row.key)
      ?.root.querySelector<HTMLInputElement>(`input[data-language="${language}"]`);
    if (field === undefined || field === null) return false;
    field.focus({ preventScroll: true });
    field.select();
    return true;
  };

  const commitField = (field: HTMLInputElement): void => {
    const parts = drawnOf(field);
    const language = field.dataset.language;
    if (parts === undefined || language === undefined) return;
    const view = events.describe(parts.row).cells.find((cell) => cell.language === language);
    if (view === undefined || field.value === shown.get(field)) return;
    events.commit(parts.row, view.language, field.value);
    // The stored text, trimmed, or kept as it was where the edit was refused.
    showValue(
      field,
      events.describe(parts.row).cells.find((cell) => cell.language === language)?.value ?? '',
    );
  };

  lines.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    const parts = drawnOf(event.target);
    if (parts !== undefined) focusKey = parts.row.key;
  });
  lines.addEventListener('focusout', (event) => {
    const to = event.relatedTarget;
    if (!(to instanceof Node) || !lines.contains(to)) focusKey = null;
  });
  lines.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement) commitField(event.target);
  });
  lines.addEventListener('keydown', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || event.isComposing) return;
    const parts = drawnOf(field);
    const language = field.dataset.language;
    if (parts === undefined || language === undefined) return;
    if (event.key === 'Escape') {
      const view = events.describe(parts.row).cells.find((cell) => cell.language === language);
      if (view !== undefined) showValue(field, view.value);
      field.blur();
      return;
    }
    if (!NEXT_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') commitField(field);
    const at = places.get(parts.row.key) ?? -1;
    const step = event.shiftKey && event.key === 'Tab' ? -1 : 1;
    // Past the column's end Tab leaves the table as it would any field.
    if (focusCell(at + step, language)) event.preventDefault();
  });
  scroller.addEventListener('scroll', () => draw(false));
  const resize = new ResizeObserver(() => draw(false));
  resize.observe(scroller);

  return {
    element: root,
    setColumns(heads, actions) {
      const cells = heads.map((text) => {
        const cell = element('span', 'editor-texts__headcell');
        write(cell, text);
        return cell;
      });
      head.replaceChildren(...cells);
      root.dataset.columns = String(heads.length);
      root.dataset.actions = String(actions);
    },
    show(next) {
      rows = next;
      places = new Map(next.map((row, index) => [row.key, index]));
      if (focusKey !== null && !places.has(focusKey)) focusKey = null;
      setStyleVar(lines, '--editor-texts-rows', `${next.length * ROW_HEIGHT}px`);
      draw(true);
    },
    refresh(key) {
      const parts = drawn.get(key);
      if (parts !== undefined) paint(parts);
    },
    dispose() {
      resize.disconnect();
    },
  };
}
