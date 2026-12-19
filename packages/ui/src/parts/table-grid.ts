import { formatMessage, messages } from '@open-northland/i18n';
import { element, onPress, setAttribute, setClass, setStyleVar, setTip, write } from './dom.js';
import {
  attachedRange,
  frozenOrder,
  type GridSort,
  nestedOrder,
  nextSort,
  scrollToRow,
  sortedKeys,
  stepRow,
} from './table-grid-model.js';
import './table-grid.css';

export interface GridColumn<R> {
  readonly id: string;
  /** The head's words: a long header's abbreviation, with the whole name in `tip`. */
  readonly label: string;
  readonly tip?: string;
  /** Glyph markup the head shows in place of its words, which stay its accessible name. */
  readonly icon?: string;
  /** The column's CSS grid track, such as `48px` or `minmax(120px, 1fr)`. */
  readonly track: string;
  /** Right aligned, with lining equal-width digits. */
  readonly numeric?: boolean;
  /** Absent leaves the column unsortable. */
  readonly compare?: (a: R, b: R) => number;
  /** The first press on the head sorts largest first. */
  readonly opensDescending?: boolean;
  /** The cell's text; `truncate` cuts a long one with an ellipsis and shows it whole as a tooltip. */
  readonly text?: (row: R) => string;
  readonly truncate?: boolean;
  /** Writes a cell `text` cannot: an icon, a meter, a sparkline. Called on every update of a shown row,
   *  so it patches rather than rebuilds. */
  readonly render?: (row: R, cell: HTMLElement) => void;
  /** Design px of the table's width under which the column is left out, so a narrow window keeps the
   *  columns that matter most. */
  readonly collapseBelow?: number;
}

export interface TableGridSpec<R, K extends string | number> {
  /** The table's accessible name. */
  readonly label: string;
  readonly columns: readonly GridColumn<R>[];
  readonly keyOf: (row: R) => K;
  readonly sort: GridSort;
  /** Rows shown muted below the rest whatever the sort, such as a good nobody makes or uses. */
  readonly inactive?: (row: R) => boolean;
  /** Rows kept under a rule below the rest whatever the sort, such as a trade no workplace employs. */
  readonly below?: (row: R) => boolean;
  /** A class the row takes besides its own, such as a log's group of rows. */
  readonly rowClass?: (row: R) => string | null;
  /** The key of the row a row stays right under whatever the order, such as a group's line over its
   *  members; null for a row of its own. A member that appears joins its group, not the table's end. */
  readonly under?: (row: R) => K | null;
  /** Sort the rows afresh on every update instead of freezing their order: a log whose rows never
   *  change, where a frozen order would only send each new row to the end. */
  readonly sortsLive?: boolean;
  /** A row was pressed or Enter was pressed on it. */
  readonly onActivate?: (row: R, event: MouseEvent | KeyboardEvent) => void;
  /** Whether a row that opens onto others is open now; null for a row that opens nothing. The Right and
   *  Left arrows open and shut the keyboard's row through {@link onExpand}. */
  readonly expanded?: (row: R) => boolean | null;
  readonly onExpand?: (row: R, open: boolean) => void;
  /** The pointer came onto a row, or left the rows (null). */
  readonly onHover?: (row: R | null) => void;
  /** The sort changed by a head press, for the owner to remember. */
  readonly onSort?: (sort: GridSort) => void;
  /** A quiet line under the head while the table has no rows, so an empty table still reads as one. */
  readonly empty?: string;
}

/** A sortable table with a sticky head that scrolls on its own and attaches only the rows in view. */
export interface TableGrid<R, K extends string | number> {
  readonly element: HTMLElement;
  update(rows: readonly R[]): void;
  /** Sort afresh on the next update: the tab was shown or the window opened. */
  thaw(): void;
  sort(): GridSort;
  /** Light one row as selected (a good whose panel is open), or none. */
  select(key: K | null): void;
  /** Move the keyboard's row to `key` and scroll it into view, as a link to the row does. */
  reveal(key: K): void;
  selected(): K | null;
  /** The key of the row shown first, or null for an empty table. */
  first(): K | null;
  /** Arrow, Home, End and Enter keys for the rows; true when the table took the key. */
  onKey(event: KeyboardEvent): boolean;
}

/** Design px of a row; `--table-row` in foundation.css. */
const ROW_PX = 28;
/** Rows attached beyond each edge of the visible strip, so a wheel turn shows written rows at once. */
const ROW_MARGIN = 8;
/** Rows attached before the table's height is known. */
const ROWS_BEFORE_MEASURE = 40;
const PAGE_ROWS = 10;

interface RowView<R> {
  readonly element: HTMLElement;
  readonly cells: readonly HTMLElement[];
  row: R;
  /** The class {@link TableGridSpec.rowClass} gave the row last. */
  extra: string | null;
}

export function createTableGrid<R, K extends string | number>(spec: TableGridSpec<R, K>): TableGrid<R, K> {
  const copy = messages().hud.tableGrid;
  const root = element('div', 'on-grid');
  root.setAttribute('role', 'grid');
  root.setAttribute('aria-label', spec.label);
  root.tabIndex = 0;
  const head = element('div', 'on-grid__head');
  head.setAttribute('role', 'row');
  const padTop = element('div', 'on-grid__pad');
  const padBottom = element('div', 'on-grid__pad');
  const emptyNote = element('p', 'on-grid__empty');
  write(emptyNote, spec.empty ?? '');
  const tail = spec.empty === undefined ? [padBottom] : [padBottom, emptyNote];
  root.append(head, padTop, ...tail);

  let sort = spec.sort;
  let rows: readonly R[] = [];
  let byKey = new Map<K, R>();
  let order: K[] | null = null;
  let selected: K | null = null;
  /** The first row under the rule {@link TableGridSpec.below} draws; null for none. */
  let ruled: K | null = null;
  /** The keyboard's row, an index into `order`; -1 for none. */
  let active = -1;
  const views = new Map<K, RowView<R>>();
  let attached: readonly K[] = [];
  /** Per column, whether the table's width leaves it out. */
  let collapsed: readonly boolean[] = [];

  const heads = spec.columns.map((column) => {
    const cell = element(column.compare === undefined ? 'span' : 'button', 'on-grid__th');
    cell.setAttribute('role', 'columnheader');
    if (cell instanceof HTMLButtonElement) cell.type = 'button';
    if (column.numeric === true) cell.classList.add('on-grid__th--num');
    if (column.icon === undefined) write(cell, column.label);
    else {
      cell.innerHTML = column.icon;
      cell.classList.add('on-grid__th--icon');
      cell.setAttribute('aria-label', column.label);
    }
    const tip = column.tip ?? (column.icon === undefined ? undefined : column.label);
    if (tip !== undefined) setTip(cell, tip);
    const compare = column.compare;
    if (compare !== undefined) {
      cell.addEventListener('click', () => {
        sort = nextSort(sort, column.id, column.opensDescending === true);
        spec.onSort?.(sort);
        order = null;
        relist();
        showTop();
      });
    }
    head.append(cell);
    return { column, cell };
  });

  /** Leave out the columns the table's `width` has no room for; 0 is a width not measured yet. */
  const fitColumns = (width: number): void => {
    const next = spec.columns.map((column) => width > 0 && width < (column.collapseBelow ?? 0));
    if (next.length === collapsed.length && next.every((out, index) => out === collapsed[index])) return;
    collapsed = next;
    const tracks = spec.columns.filter((_, index) => collapsed[index] !== true).map((column) => column.track);
    setStyleVar(root, '--grid-columns', tracks.join(' '));
    for (const [index, { cell }] of heads.entries()) cell.hidden = collapsed[index] === true;
    for (const view of views.values()) hideCollapsed(view);
  };
  const hideCollapsed = (view: RowView<R>): void => {
    for (const [index, cell] of view.cells.entries()) cell.hidden = collapsed[index] === true;
  };

  const showSort = (): void => {
    for (const { column, cell } of heads) {
      const direction = column.id !== sort.column ? 'none' : sort.descending ? 'descending' : 'ascending';
      setAttribute(cell, 'aria-sort', direction);
      if (direction === 'none') {
        if (column.icon === undefined) cell.removeAttribute('aria-label');
        else setAttribute(cell, 'aria-label', column.label);
      } else {
        // The name only: the tip, a sentence of its own, stays the head's description.
        const template = direction === 'descending' ? copy.sortedDescending : copy.sortedAscending;
        setAttribute(cell, 'aria-label', formatMessage(template, { column: column.label }));
      }
    }
  };

  const buildRow = (row: R): RowView<R> => {
    const node = element('div', 'on-grid__row');
    node.setAttribute('role', 'row');
    const cells = spec.columns.map((column) => {
      const cell = element('span', 'on-grid__td');
      cell.setAttribute('role', 'gridcell');
      if (column.numeric === true) cell.classList.add('on-grid__td--num');
      if (column.truncate === true) cell.classList.add('on-grid__td--truncate');
      node.append(cell);
      return cell;
    });
    const view: RowView<R> = { element: node, cells, row, extra: null };
    hideCollapsed(view);
    onPress(node, (event) => {
      const at = order?.indexOf(spec.keyOf(view.row)) ?? -1;
      if (at >= 0) setActive(at, false);
      spec.onActivate?.(view.row, event);
    });
    if (spec.onHover !== undefined) {
      const hover = spec.onHover;
      node.addEventListener('pointerenter', () => hover(view.row));
      node.addEventListener('pointerleave', () => hover(null));
    }
    return view;
  };

  const writeRow = (view: RowView<R>, key: K): void => {
    const { row } = view;
    for (const [index, column] of spec.columns.entries()) {
      const cell = view.cells[index];
      if (cell === undefined) continue;
      if (column.text !== undefined) {
        const value = column.text(row);
        write(cell, value);
        if (column.truncate === true) setTip(cell, value);
      }
      column.render?.(row, cell);
    }
    const extra = spec.rowClass?.(row) ?? null;
    if (extra !== view.extra) {
      if (view.extra !== null) view.element.classList.remove(view.extra);
      if (extra !== null) view.element.classList.add(extra);
      view.extra = extra;
    }
    setClass(view.element, 'on-grid__row--inactive', spec.inactive?.(row) === true);
    setClass(view.element, 'on-grid__row--ruled', key === ruled);
    setAttribute(view.element, 'aria-selected', String(key === selected));
    setClass(view.element, 'on-grid__row--active', order?.[active] === key);
    const expanded = spec.expanded?.(row) ?? null;
    if (expanded === null) view.element.removeAttribute('aria-expanded');
    else setAttribute(view.element, 'aria-expanded', String(expanded));
  };

  const viewPx = (): number => root.clientHeight;

  const attach = (): void => {
    const keys = order ?? [];
    const range = attachedRange(
      root.scrollTop,
      viewPx(),
      ROW_PX,
      keys.length,
      ROW_MARGIN,
      ROWS_BEFORE_MEASURE,
    );
    const nodes: HTMLElement[] = [];
    const shown: K[] = [];
    for (let at = range.first; at <= range.last; at++) {
      const key = keys[at];
      const row = key === undefined ? undefined : byKey.get(key);
      if (key === undefined || row === undefined) continue;
      let view = views.get(key);
      if (view === undefined) {
        view = buildRow(row);
        views.set(key, view);
      }
      view.row = row;
      writeRow(view, key);
      nodes.push(view.element);
      shown.push(key);
    }
    padTop.style.height = `${Math.max(0, range.first) * ROW_PX}px`;
    padBottom.style.height = `${Math.max(0, keys.length - range.last - 1) * ROW_PX}px`;
    emptyNote.hidden = keys.length > 0;
    const moved = shown.length !== attached.length || shown.some((key, index) => key !== attached[index]);
    if (moved) {
      const focused = document.activeElement;
      root.replaceChildren(head, padTop, ...nodes, ...tail);
      if (focused instanceof HTMLElement && root.contains(focused)) focused.focus({ preventScroll: true });
      attached = shown;
    }
  };

  const sinks = (row: R): boolean => spec.inactive?.(row) === true || spec.below?.(row) === true;
  const relist = (): void => {
    const column = spec.columns.find((c) => c.id === sort.column);
    const sorted = sortedKeys(rows, spec.keyOf, column?.compare, sort.descending, sinks);
    const activeKey = order?.[active];
    const frozen = frozenOrder(spec.sortsLive === true ? null : order, sorted, (key) => {
      const row = byKey.get(key);
      return row !== undefined && sinks(row);
    });
    const { under } = spec;
    order =
      under === undefined
        ? frozen
        : nestedOrder(frozen, (key) => {
            const row = byKey.get(key);
            return row === undefined ? null : under(row);
          });
    ruled =
      order.find((key) => {
        const row = byKey.get(key);
        return row !== undefined && spec.below?.(row) === true;
      }) ?? null;
    for (const key of views.keys()) if (!byKey.has(key)) views.delete(key);
    active = activeKey === undefined ? -1 : order.indexOf(activeKey);
    showSort();
    attach();
  };

  const setActive = (index: number, scroll: boolean): void => {
    const previous = order?.[active];
    active = index;
    const key = order?.[active];
    for (const changed of [previous, key]) {
      if (changed === undefined) continue;
      const view = views.get(changed);
      if (view !== undefined) setClass(view.element, 'on-grid__row--active', changed === key);
    }
    if (scroll && index >= 0) {
      const next = scrollToRow(index, root.scrollTop, viewPx(), ROW_PX, head.offsetHeight);
      if (next !== root.scrollTop) root.scrollTop = next;
      attach();
      // A table laid out whole inside its owner's scroll brings the row into that view instead.
      if (root.scrollHeight <= root.clientHeight && key !== undefined) {
        views.get(key)?.element.scrollIntoView?.({ block: 'nearest' });
      }
    }
  };

  /** A new sort reads from its first row: the table's top comes into view. */
  const showTop = (): void => {
    if (root.scrollHeight > root.clientHeight) {
      root.scrollTop = 0;
      attach();
      return;
    }
    const scroller = root.parentElement;
    if (scroller !== null && root.getBoundingClientRect().top < scroller.getBoundingClientRect().top) {
      root.scrollIntoView?.({ block: 'start' });
    }
  };

  const onKey = (event: KeyboardEvent): boolean => {
    const count = order?.length ?? 0;
    const step: Readonly<Record<string, number>> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: PAGE_ROWS,
      PageUp: -PAGE_ROWS,
    };
    const delta = step[event.key];
    if (delta !== undefined) {
      setActive(stepRow(active, delta, count), true);
      return true;
    }
    if (event.key === 'Home' || event.key === 'End') {
      setActive(count === 0 ? -1 : event.key === 'Home' ? 0 : count - 1, true);
      return true;
    }
    const key = order?.[active];
    const row = key === undefined ? undefined : byKey.get(key);
    if (row === undefined) return false;
    if (event.key === 'Enter') {
      spec.onActivate?.(row, event);
      return true;
    }
    const open = event.key === 'ArrowRight' ? true : event.key === 'ArrowLeft' ? false : null;
    const expanded = spec.expanded?.(row) ?? null;
    if (open === null || expanded === null) return false;
    if (open !== expanded) spec.onExpand?.(row, open);
    return true;
  };

  fitColumns(0);
  if (typeof ResizeObserver !== 'undefined') {
    // A table laid out whole in its owner's scroll grows as its pads take the rows' height, so a new
    // height attaches the rows it now shows.
    new ResizeObserver(() => {
      fitColumns(root.clientWidth);
      attach();
    }).observe(root);
  }
  root.addEventListener('scroll', () => attach());
  root.addEventListener('keydown', (event) => {
    if (event.target !== root || !onKey(event)) return;
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    element: root,
    update(next) {
      rows = next;
      byKey = new Map(next.map((row) => [spec.keyOf(row), row]));
      relist();
    },
    thaw() {
      order = null;
    },
    sort: () => sort,
    select(key) {
      if (selected === key) return;
      const previous = selected;
      selected = key;
      for (const changed of [previous, key]) {
        if (changed === null) continue;
        const view = views.get(changed);
        if (view !== undefined) setAttribute(view.element, 'aria-selected', String(changed === key));
      }
    },
    selected: () => selected,
    first: () => order?.[0] ?? null,
    reveal(key) {
      const at = order?.indexOf(key) ?? -1;
      if (at >= 0) setActive(at, true);
    },
    onKey,
  };
}
