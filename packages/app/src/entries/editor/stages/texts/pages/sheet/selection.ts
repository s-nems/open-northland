import type { SheetParts } from './parts.js';

export interface RowSelection {
  /** The rows selected, top down. */
  keys(): readonly string[];
  /** Select `keys`; none drops the anchor. */
  select(keys: readonly string[]): void;
  /** Select the rows from `from`, which anchors the selection, to `to`. */
  span(from: string, to: string): void;
  /** Select every row, anchored at the first. */
  all(): void;
  /** Grow or shrink the selection by a row towards `by`, from row `key` while it anchors nothing. */
  extend(key: string, by: -1 | 1): void;
  /** Drop the rows a redraw took away, the anchor kept. */
  keep(shown: ReadonlySet<string>): void;
}

/** The selection of `parts`' rows; `changed` hears of each selection the author makes. */
export function createRowSelection(parts: SheetParts, changed: () => void): RowSelection {
  /** The rows selected as wholes, from `anchor` on. */
  let selected: string[] = [];
  let anchor: string | null = null;

  function mark(): void {
    for (const each of parts.rows()) {
      const on = selected.includes(each.row.key);
      each.line.dataset.selected = String(on);
      each.under.dataset.selected = String(on);
    }
  }

  function select(keys: readonly string[]): void {
    selected = [...keys];
    if (selected.length === 0) anchor = null;
    mark();
    changed();
  }

  return {
    keys: () => selected,
    select,
    span(from, to) {
      const order = parts.order();
      anchor = from;
      const a = order.indexOf(from);
      const b = order.indexOf(to);
      select(order.slice(Math.min(a, b), Math.max(a, b) + 1));
    },
    all() {
      const order = parts.order();
      anchor = order[0] ?? null;
      select(order);
    },
    extend(key, by) {
      const order = parts.order();
      anchor ??= key;
      const from = order.indexOf(anchor);
      const last = selected.length === 0 ? key : (selected.at(by < 0 ? 0 : -1) ?? key);
      const held = selected.length > 1 && order.indexOf(last) !== from ? last : key;
      const to = Math.min(order.length - 1, Math.max(0, order.indexOf(held) + by));
      select(order.slice(Math.min(from, to), Math.max(from, to) + 1));
    },
    keep(shown) {
      selected = selected.filter((key) => shown.has(key));
      mark();
    },
  };
}
