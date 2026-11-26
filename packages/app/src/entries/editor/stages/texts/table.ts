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
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { shownMapText } from '../../shell/map-text.js';
import type { TextRow } from './rows.js';

/** Design px of a row: the „Gdzie” link over the kind of text, and two lines of a text. An editor
 *  design value. */
const ROW_HEIGHT = 46;
/** Rows drawn beyond each edge of the view, in design px, so a scroll shows no gap before the next draw. */
const DRAWN_MARGIN_PX = 230;
/** Design px a field that holds the keyboard grows to before it scrolls, an editor design value. */
const MAX_FIELD_PX = 180;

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
  /** Tags after the text, such as „do sprawdzenia”. */
  readonly tags: readonly CellTag[];
  readonly label: string;
  /** The longest text the editor offers here, or null for no bound of its own. */
  readonly maxLength: number | null;
  /** The text may hold line breaks: Shift + Enter writes one. */
  readonly lineBreaks: boolean;
}

/** What a row shows. */
export interface RowView {
  readonly where: string;
  /** The other places that use the text, for the tooltip of „Gdzie”; empty for none. */
  readonly places: string;
  /** The tooltip of „Gdzie” as a link; null where it leads nowhere. */
  readonly link: string | null;
  readonly kind: string;
  readonly cells: readonly CellView[];
  /** Offers „Usuń”. */
  readonly drop: boolean;
}

export interface TextTableEvents {
  describe(row: TextRow): RowView;
  /** Write `value` in `language`; `joined` says line breaks were made spaces in a one-line text. */
  commit(row: TextRow, language: Language, value: string, joined: boolean): void;
  open(row: TextRow): void;
  drop(row: TextRow): void;
}

/** A cell of the table the keyboard stands on. */
export interface TableCell {
  readonly key: string;
  readonly slot: number;
}

export interface TextTable {
  readonly element: HTMLElement;
  /** The column heads: „Gdzie”, the required language, the second one when shown; `actions` adds a
   *  column for „Usuń”. */
  setColumns(heads: readonly string[], actions: boolean): void;
  /** List `rows`, drawing the ones in view anew; `missingFirst` makes the first missing cell the
   *  table's tab stop, as „Tylko brakujące” wants. */
  show(rows: readonly TextRow[], missingFirst: boolean): void;
  /** Paint row `key` again from its view, a field that holds the keyboard excepted. */
  refresh(key: string): void;
  /** The cell the keyboard stands on, or null. */
  focused(): TableCell | null;
  /** Put the keyboard on a cell; false where the table lists no such cell. */
  focus(cell: TableCell): boolean;
  /** Put the keyboard on the first missing translation the table lists. */
  focusFirstMissing(): boolean;
  dispose(): void;
}

interface DrawnRow {
  readonly root: HTMLElement;
  readonly link: HTMLButtonElement;
  readonly label: HTMLElement;
  readonly kind: HTMLElement;
  readonly cells: readonly HTMLElement[];
  readonly drop: HTMLButtonElement;
  row: TextRow;
}

/** The slot of a cell: 0 the required language, 1 the second one. */
const SLOT_ATTRIBUTE = 'slot';
const CTRL_STEPS: Readonly<Record<string, readonly [rows: number, items: number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * The table of „Teksty reguł” (UI.md "Tab „Teksty reguł”"): a row per text with „Gdzie”, the required
 * language and the second one, edited in place. Only the rows in view are in the document, at a fixed
 * height, so the largest table draws as fast as a short one; a row whose cell holds the keyboard stays
 * while it is scrolled away, with what the author typed.
 *
 * A cell shows two lines of its text, each hidden character as a mark; the keyboard turns it into a
 * field that grows with the text up to {@link MAX_FIELD_PX}. The table is one tab stop. Inside it Tab
 * and Shift + Tab go from cell to cell along a row and on to the next one; Enter commits and goes down
 * the column and Shift + Enter up it, or writes a line break in a text that holds lines; Ctrl with an
 * arrow goes to the neighbouring cell, „Gdzie” and „Usuń” included, while the field holds no change.
 * A cell commits when it is left; Esc puts the stored text back and stays.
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
  setStyleVar(root, '--editor-texts-field-max', `${MAX_FIELD_PX}px`);

  /** What each field showed of its stored text, which a browser may change on the way in: only what
   *  the author typed over it commits. */
  const shown = new WeakMap<HTMLTextAreaElement, string>();
  let rows: readonly TextRow[] = [];
  let places = new Map<string, number>();
  const drawn = new Map<string, DrawnRow>();
  const rowOf = new WeakMap<Element, DrawnRow>();
  /** The row whose cell holds the keyboard, kept while scrolled away. */
  let focusKey: string | null = null;
  let range: { readonly from: number; readonly to: number } | null = null;
  let missingFirst = false;

  const drawnOf = (node: Element): DrawnRow | undefined => {
    const line = node.closest('.editor-texts__row');
    return line === null ? undefined : rowOf.get(line);
  };
  const fieldOf = (cell: HTMLElement): HTMLTextAreaElement | null => cell.querySelector('textarea');
  /** What the keyboard stands on in a cell: its field, or its text where it is read only. */
  const targetOf = (cell: HTMLElement): HTMLElement | null =>
    cell.hidden ? null : (fieldOf(cell) ?? cell.querySelector<HTMLElement>('.editor-texts__show'));
  const fit = (field: HTMLTextAreaElement): void => {
    field.style.height = '';
    if (document.activeElement !== field) return;
    field.style.height = `${Math.min(field.scrollHeight, MAX_FIELD_PX)}px`;
  };
  const showValue = (field: HTMLTextAreaElement, value: string): void => {
    field.value = value;
    shown.set(field, field.value);
    fit(field);
  };
  const unchanged = (field: HTMLTextAreaElement): boolean => field.value === shown.get(field);

  const paintCell = (cell: HTMLElement, view: CellView | undefined): void => {
    setHidden(cell, view === undefined);
    if (view === undefined) return;
    cell.dataset.language = view.language;
    if (view.missing) cell.dataset.missing = '';
    else delete cell.dataset.missing;
    const text = cell.querySelector<HTMLElement>('.editor-texts__show');
    if (text !== null) {
      write(
        text,
        view.value === '' ? view.placeholder : shownMapText(view.value, { lineBreaks: view.lineBreaks }),
      );
      text.dataset.empty = String(view.value === '');
      text.dataset.lines = String(view.lineBreaks);
      setAttribute(text, 'aria-label', view.label);
    }
    let field = fieldOf(cell);
    if (!view.editable) field?.remove();
    else {
      if (field === null) {
        field = element('textarea', 'editor-texts__cell');
        field.spellcheck = false;
        field.rows = 1;
        cell.append(field);
      }
      // The column can show another language since the field was made; the field writes the one shown.
      const moved = field.dataset.language !== view.language;
      field.dataset.language = view.language;
      field.dataset.lines = String(view.lineBreaks);
      // A focused field keeps typing it has not committed; an undo or redo still shows in it.
      if (moved || document.activeElement !== field || unchanged(field)) showValue(field, view.value);
      field.placeholder = view.placeholder;
      setAttribute(field, 'aria-label', view.label);
      if (view.maxLength === null) field.removeAttribute('maxlength');
      else field.maxLength = view.maxLength;
      setTip(field, view.tags.map((tag) => tag.tip).join(' '));
    }
    for (const old of cell.querySelectorAll('.editor-texts__stale')) old.remove();
    for (const { text: word, tip } of view.tags) {
      const tag = element('span', 'editor-texts__stale');
      write(tag, word);
      setTip(tag, tip);
      cell.append(tag);
    }
  };

  const paint = (parts: DrawnRow): void => {
    const view = events.describe(parts.row);
    const linked = view.link !== null;
    setHidden(parts.link, !linked);
    setHidden(parts.label, linked);
    write(parts.link, linked ? view.where : '');
    write(parts.label, linked ? '' : view.where);
    const tip = [view.link ?? '', view.places].filter((part) => part !== '').join(' ');
    setTip(parts.link, tip);
    setTip(parts.label, view.places);
    write(parts.kind, view.kind);
    parts.cells.forEach((cell, at) => {
      paintCell(cell, view.cells[at]);
    });
    setHidden(parts.drop, !view.drop);
    parts.root.dataset.skipped = String(parts.row.skipped);
  };

  const create = (row: TextRow): DrawnRow => {
    const line = element('div', 'editor-texts__row');
    line.setAttribute('role', 'listitem');
    const where = element('div', 'editor-texts__where');
    const link = button('editor-texts__link editor-maptext');
    link.tabIndex = -1;
    link.addEventListener('click', () => {
      const own = drawnOf(line);
      if (own !== undefined) events.open(own.row);
    });
    const label = element('span', 'editor-texts__place editor-maptext');
    const kind = element('small', 'editor-texts__kind');
    where.append(link, label, kind);
    const cells = [0, 1].map((slot) => {
      const cell = element('div', 'editor-texts__cellbox');
      cell.dataset[SLOT_ATTRIBUTE] = String(slot);
      const text = element('div', 'editor-texts__show editor-maptext');
      text.tabIndex = -1;
      cell.append(text);
      return cell;
    });
    const actions = element('div', 'editor-texts__actions');
    const drop = button('on-button');
    drop.tabIndex = -1;
    write(drop, words.drop);
    setTip(drop, words.dropTip);
    drop.addEventListener('click', () => {
      const own = drawnOf(line);
      if (own !== undefined) events.drop(own.row);
    });
    actions.append(drop);
    line.append(where, ...cells, actions);
    const parts: DrawnRow = { root: line, link, label, kind, cells, drop, row };
    rowOf.set(line, parts);
    paint(parts);
    return parts;
  };

  /** One tab stop: what holds the keyboard, else the first missing cell drawn while `missingFirst`,
   *  else the first cell of the top row drawn. */
  const restTabStop = (): void => {
    const targets = [...drawn.values()].flatMap(itemsOf);
    let resting = targets.find((target) => target === document.activeElement);
    if (resting === undefined) {
      const ordered = [...drawn.values()].sort(
        (a, b) => (places.get(a.row.key) ?? 0) - (places.get(b.row.key) ?? 0),
      );
      const missing = missingFirst
        ? ordered
            .flatMap((parts) =>
              parts.cells.filter((cell) => !cell.hidden && cell.dataset.missing !== undefined),
            )
            .map(targetOf)[0]
        : undefined;
      resting = missing ?? cellsOf(ordered[0] ?? null)[0] ?? undefined;
    }
    for (const target of targets) target.tabIndex = target === resting ? 0 : -1;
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

  /** Scroll so row `index` is wholly in view and draw it. */
  const bringIntoView = (index: number): void => {
    const top = index * ROW_HEIGHT;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + ROW_HEIGHT > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + ROW_HEIGHT - scroller.clientHeight;
    draw(false);
  };

  /** What the keyboard can stand on in row `index`, in its order: „Gdzie”, the cells, „Usuń”. */
  const itemsOf = (parts: DrawnRow): HTMLElement[] =>
    [
      parts.link.hidden ? null : parts.link,
      ...parts.cells.map(targetOf),
      parts.drop.hidden ? null : parts.drop,
    ].filter((item): item is HTMLElement => item !== null);
  const cellsOf = (parts: DrawnRow | null): HTMLElement[] =>
    parts === null ? [] : parts.cells.map(targetOf).filter((item): item is HTMLElement => item !== null);
  const focusTarget = (target: HTMLElement): void => {
    target.focus({ preventScroll: true });
    if (target instanceof HTMLTextAreaElement) target.select();
  };

  /** Put the keyboard on item `pick` of row `index`, drawn and in view; false where there is none. */
  const focusIn = (index: number, pick: (parts: DrawnRow) => HTMLElement | undefined): boolean => {
    const row = rows[index];
    if (row === undefined) return false;
    focusKey = row.key;
    bringIntoView(index);
    const parts = drawn.get(row.key);
    const target = parts === undefined ? undefined : pick(parts);
    if (target === undefined) return false;
    focusTarget(target);
    return true;
  };
  const focusCell = ({ key, slot }: TableCell): boolean => {
    const index = places.get(key);
    if (index === undefined) return false;
    return focusIn(index, (parts) => {
      const cell = parts.cells[slot];
      return cell === undefined ? undefined : (targetOf(cell) ?? undefined);
    });
  };
  const slotOf = (target: HTMLElement): number =>
    Number(target.closest<HTMLElement>('.editor-texts__cellbox')?.dataset[SLOT_ATTRIBUTE] ?? 0);

  const commitField = (field: HTMLTextAreaElement): void => {
    const parts = drawnOf(field);
    const language = field.dataset.language;
    if (parts === undefined || language === undefined || unchanged(field)) return;
    const view = events.describe(parts.row).cells.find((cell) => cell.language === language);
    if (view === undefined) return;
    const value = view.lineBreaks ? field.value : field.value.replace(/\s*[\r\n]+\s*/g, ' ');
    events.commit(parts.row, view.language, value, value !== field.value);
    // The stored text, trimmed, or kept as it was where the edit was refused.
    showValue(
      field,
      events.describe(parts.row).cells.find((cell) => cell.language === language)?.value ?? '',
    );
  };

  lines.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    const parts = drawnOf(event.target);
    if (parts !== undefined) focusKey = parts.row.key;
    if (event.target instanceof HTMLTextAreaElement) fit(event.target);
  });
  lines.addEventListener('focusout', (event) => {
    if (event.target instanceof HTMLTextAreaElement) {
      commitField(event.target);
      event.target.style.height = '';
    }
    const to = event.relatedTarget;
    if (!(to instanceof Node) || !lines.contains(to)) {
      focusKey = null;
      restTabStop();
    }
  });
  lines.addEventListener('input', (event) => {
    if (event.target instanceof HTMLTextAreaElement) fit(event.target);
  });
  lines.addEventListener('keydown', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || event.isComposing || event.altKey) return;
    const parts = drawnOf(target);
    if (parts === undefined) return;
    const index = places.get(parts.row.key) ?? -1;
    const field = target instanceof HTMLTextAreaElement ? target : null;
    const inCell = target.closest('.editor-texts__cellbox') !== null;
    if (event.key === 'Escape' && field !== null) {
      // Esc puts the stored text back and stays; the shell's Esc closes nothing here.
      const view = events.describe(parts.row).cells.find((cell) => cell.language === field.dataset.language);
      if (view !== undefined) showValue(field, view.value);
      field.select();
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const step = CTRL_STEPS[event.key];
    if (ctrl && step !== undefined && (field === null || unchanged(field))) {
      const [rowStep, itemStep] = step;
      const items = itemsOf(parts);
      const at = items.indexOf(target);
      const moved =
        rowStep !== 0
          ? focusIn(index + rowStep, (next) => {
              const nextItems = itemsOf(next);
              return nextItems[Math.min(at, nextItems.length - 1)];
            })
          : (() => {
              const next = items[at + itemStep];
              if (next !== undefined) focusTarget(next);
              return next !== undefined;
            })();
      if (moved) event.preventDefault();
      return;
    }
    if (ctrl || !inCell) return;
    if (event.key === 'Tab') {
      const cells = cellsOf(parts);
      const at = cells.indexOf(target);
      const next = event.shiftKey ? cells[at - 1] : cells[at + 1];
      if (next !== undefined) focusTarget(next);
      const moved =
        next !== undefined ||
        focusIn(index + (event.shiftKey ? -1 : 1), (row) => {
          const rowCells = cellsOf(row);
          return event.shiftKey ? rowCells.at(-1) : rowCells[0];
        });
      // Past the table's first or last cell Tab leaves it as it would any field.
      if (moved) event.preventDefault();
      return;
    }
    if (event.key !== 'Enter') return;
    if (event.shiftKey && field?.dataset.lines === 'true') return;
    event.preventDefault();
    if (field !== null) commitField(field);
    const slot = slotOf(target);
    focusIn(index + (event.shiftKey ? -1 : 1), (row) => {
      const cell = row.cells[slot];
      return cell === undefined ? undefined : (targetOf(cell) ?? undefined);
    });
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
    show(next, landOnMissing) {
      rows = next;
      missingFirst = landOnMissing;
      places = new Map(next.map((row, index) => [row.key, index]));
      if (focusKey !== null && !places.has(focusKey)) focusKey = null;
      setStyleVar(lines, '--editor-texts-rows', `${next.length * ROW_HEIGHT}px`);
      draw(true);
    },
    refresh(key) {
      const parts = drawn.get(key);
      if (parts !== undefined) paint(parts);
      restTabStop();
    },
    focused() {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !lines.contains(active)) return null;
      const parts = drawnOf(active);
      return parts === undefined ? null : { key: parts.row.key, slot: slotOf(active) };
    },
    focus: focusCell,
    focusFirstMissing() {
      const first = rows.find((row) => events.describe(row).cells[1]?.missing === true);
      return first !== undefined && focusCell({ key: first.key, slot: 1 });
    },
    dispose() {
      resize.disconnect();
    },
  };
}
