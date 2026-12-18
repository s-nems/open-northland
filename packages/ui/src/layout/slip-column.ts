import { GOAL_SLIP, TOP_BAR_HEIGHT } from './regions.js';

const COLUMN_CLASS = 'on-slip-column';

/** The slips that share the column: the mission's goals and the map's buttons. */
export type SlipId = 'goals' | 'actions';

/**
 * The column under the top bar's right end that the goal slip and the map's buttons share: their tabs
 * stand in one row and one sheet is open at a time. A slip that has something to show is present; the
 * open one is the tab last pressed, else the first present one, until the player folds it.
 */
export interface SlipColumn {
  readonly element: HTMLElement;
  /** Say whether slip `id` has anything to show. */
  present(id: SlipId, on: boolean): void;
  /** The slip whose sheet is open; null when the column is folded or empty. */
  open(): SlipId | null;
  /** A press of `id`'s tab: open its sheet, or fold the column when it is the open one. */
  toggle(id: SlipId): void;
  /** Open `id`'s sheet whatever the player last pressed; it opens once the slip is present. */
  show(id: SlipId): void;
  /** Hear of a change of the open slip that slip `id` did not make itself. */
  onChange(id: SlipId, listener: () => void): void;
}

const SLIP_ORDER: readonly SlipId[] = ['goals', 'actions'];
const columns = new WeakMap<HTMLElement, SlipColumn>();

/** The plane's slip column, made on first ask and found by its element after. */
export function slipColumn(plane: HTMLElement): SlipColumn {
  const found = plane.querySelector<HTMLElement>(`:scope > .${COLUMN_CLASS}`);
  const held = found === null ? undefined : columns.get(found);
  if (held !== undefined) return held;
  const element = plane.ownerDocument.createElement('div');
  element.className = COLUMN_CLASS;
  element.style.right = `${GOAL_SLIP.right}px`;
  element.style.width = `${GOAL_SLIP.width}px`;
  element.style.top = `${TOP_BAR_HEIGHT + 1}px`;
  plane.append(element);

  const present = new Set<SlipId>();
  const listeners = new Map<SlipId, () => void>();
  /** The tab the player last pressed open, and whether the last press folded the column. */
  let picked: SlipId | null = null;
  let folded = false;
  const open = (): SlipId | null => {
    if (folded) return null;
    if (picked !== null && present.has(picked)) return picked;
    return SLIP_ORDER.find((id) => present.has(id)) ?? null;
  };
  /** Run `change` and tell every slip but `by` when it moved the open slip. */
  const changing = (by: SlipId, change: () => void): void => {
    const before = open();
    change();
    if (open() === before) return;
    for (const [id, listener] of listeners) if (id !== by) listener();
  };
  const column: SlipColumn = {
    element,
    present: (id, on) =>
      changing(id, () => {
        if (on) present.add(id);
        else present.delete(id);
      }),
    open,
    toggle: (id) =>
      changing(id, () => {
        if (open() === id) folded = true;
        else {
          picked = id;
          folded = false;
        }
      }),
    show: (id) =>
      changing(id, () => {
        picked = id;
        folded = false;
      }),
    onChange: (id, listener) => {
      listeners.set(id, listener);
    },
  };
  columns.set(element, column);
  return column;
}
