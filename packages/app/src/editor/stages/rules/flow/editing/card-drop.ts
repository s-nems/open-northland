import type { OrderDrop } from '@open-northland/editor/rules';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { cardRect, columnLeft, type FlowGrid, type GridPlace } from '../layout.js';
import type { ViewPoint } from '../view.js';

/** What a card dragged to a point does there: in its own column it moves in rule order to insertion
 *  line `line` (0 above its first card); into „Od początku” from another column, or out of it, it
 *  switches its rule on or off at the start. */
export type CardDrop =
  | { readonly kind: 'order'; readonly line: number }
  | { readonly kind: 'start'; readonly inStart: boolean }
  | null;

/** The column whose drop area holds grid x `x`: its cards and half of the gap on either side. */
const columnUnder = ({ metrics }: FlowGrid, x: number): number =>
  Math.max(
    0,
    Math.floor((x - metrics.pad + metrics.columnGap / 2) / (metrics.cardWidth + metrics.columnGap)),
  );

/** The drop of the card at `from` on `grid` at grid point `at`. */
export function cardDrop(grid: FlowGrid, from: GridPlace, at: ViewPoint): CardDrop {
  const column = columnUnder(grid, at.x);
  if (column === from.column) {
    const { pad, cardHeight, rowGap } = grid.metrics;
    const below = Math.floor((at.y - pad - cardHeight / 2) / (cardHeight + rowGap)) + 1;
    const cards = grid.columns[column]?.rules.length ?? 0;
    return { kind: 'order', line: Math.min(Math.max(below, 0), cards) };
  }
  if (grid.columns[0]?.kind !== 'start') return null;
  if (from.column === 0) return { kind: 'start', inStart: false };
  return column === 0 ? { kind: 'start', inStart: true } : null;
}

/** What a card drag shows of its drop: „Od początku” outlined as what takes a switch, or the insertion
 *  line of a reorder, refused where it would leave the rule's folder. */
export interface DropMarks {
  /** Show the marks for a drag of a card from `from`, `active` on at the start. */
  begin(canvas: HTMLElement, grid: FlowGrid, from: GridPlace, active: boolean): void;
  /** Show `drop`, judged `order` where it reorders. */
  show(drop: CardDrop, order: OrderDrop | null): void;
  end(): void;
}

export function createDropMarks(otherFolder: string): DropMarks {
  const area = element('div', 'editor-flow__start-drop');
  const line = element('div', 'editor-flow__order-line');
  const note = element('span', 'editor-flow__order-note');
  write(note, otherFolder);
  line.append(note);
  let place: { readonly grid: FlowGrid; readonly from: GridPlace; readonly active: boolean } | null = null;
  return {
    begin(canvas, grid, from, active) {
      place = { grid, from, active };
      const rect = cardRect(grid, from);
      line.style.left = `${rect.x}px`;
      line.style.width = `${rect.w}px`;
      line.hidden = true;
      canvas.append(line);
      if (grid.columns[0]?.kind !== 'start') return;
      area.dataset.drop = active ? 'out' : 'in';
      area.style.width = `${columnLeft(grid, 1) - grid.metrics.columnGap / 2}px`;
      area.style.height = `${grid.height}px`;
      canvas.append(area);
    },
    show(drop, order) {
      if (place === null) return;
      const ordering = drop?.kind === 'order';
      area.hidden = ordering;
      area.classList.toggle('is-over', drop?.kind === 'start' && drop.inStart && !place.active);
      area.classList.toggle('is-left', drop?.kind === 'start' && !drop.inStart && place.active);
      line.hidden = !ordering || order === null || order.kind === 'none';
      if (!ordering) return;
      const { grid, from } = place;
      line.style.top = `${cardRect(grid, { column: from.column, row: drop.line }).y - grid.metrics.rowGap / 2}px`;
      line.classList.toggle('is-refused', order?.kind === 'refused');
    },
    end() {
      place = null;
      area.remove();
      line.remove();
      area.hidden = false;
      area.classList.remove('is-over', 'is-left');
    },
  };
}
