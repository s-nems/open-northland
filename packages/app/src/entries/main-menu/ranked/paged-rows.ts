import type { ApiResult } from '@open-northland/client-shell/api/client';
import { RANKED_PAGE } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';

/** One answer of a list the server gives a page at a time. */
export interface RowPage<Row> {
  readonly total: number;
  readonly offset: number;
  readonly rows: readonly Row[];
}

export interface PagedRowsSpec<Row> {
  /** With its head already. */
  readonly table: HTMLTableElement;
  /** What scrolls the table. */
  readonly scroller: HTMLElement;
  readonly load: (offset: number) => Promise<ApiResult<RowPage<Row>>>;
  readonly row: (row: Row) => HTMLTableRowElement;
}

export interface PagedRows<Row> {
  /** Shows a list from the answer that came first, which may be any page of it. */
  show(first: RowPage<Row>): void;
  /** Writes the loaded rows afresh. */
  repaint(): void;
  /** Brings the row at `index` of the list to the middle of the view; null while it is not loaded. */
  reveal(index: number): HTMLTableRowElement | null;
  dispose(): void;
}

export interface Span {
  readonly from: number;
  readonly count: number;
}

/** `total` rows as spans of at most a page, one of which begins at `offset`: the answer that came first
 *  fills it whole. */
export function pageSpans(total: number, offset: number): readonly Span[] {
  const spans: Span[] = [];
  const head = offset % RANKED_PAGE;
  if (head > 0) spans.push({ from: 0, count: Math.min(head, total) });
  for (let from = head; from < total; from += RANKED_PAGE) {
    spans.push({ from, count: Math.min(RANKED_PAGE, total - from) });
  }
  return spans;
}

interface Part<Row> extends Span {
  readonly body: HTMLTableSectionElement;
  state: 'waiting' | 'loading' | 'failed' | 'loaded';
  rows: readonly Row[];
}

/**
 * A table that reads as one list while its rows come a page at a time: a page not loaded yet holds the
 * height of its rows, so the scroll bar is true from the start, and it loads when it comes near the view.
 */
export function pagedRows<Row>(spec: PagedRowsSpec<Row>): PagedRows<Row> {
  const { table, scroller } = spec;
  let parts: Part<Row>[] = [];
  /** A list shown anew takes no answer of the one before. */
  let shown = 0;
  let frame = 0;

  const gap = (part: Part<Row>, content: HTMLElement | null): void => {
    const row = node('tr', 'ranking-gap');
    const cell = node('td');
    cell.colSpan = table.tHead?.rows[0]?.cells.length ?? 1;
    cell.style.setProperty('--rows', String(part.count));
    if (content !== null) cell.append(content);
    row.append(cell);
    part.body.replaceChildren(row);
  };
  const fill = (part: Part<Row>, rows: readonly Row[]): void => {
    part.state = 'loaded';
    part.rows = rows.slice(0, part.count);
    part.body.replaceChildren(...part.rows.map(spec.row));
  };
  const partOf = (span: Span): Part<Row> => {
    const part: Part<Row> = { ...span, body: node('tbody'), state: 'waiting', rows: [] };
    gap(part, null);
    return part;
  };

  const load = async (part: Part<Row>): Promise<void> => {
    const mine = shown;
    part.state = 'loading';
    const answer = await spec.load(part.from);
    if (mine !== shown) return;
    if (answer.ok) {
      fill(part, answer.value.rows);
      schedule();
      return;
    }
    part.state = 'failed';
    const copy = messages().ranking.failures;
    const failed = node('div', 'ranking-gap__failed', copy.part);
    const retry = node('button', 'main-menu__ghost', copy.retry);
    retry.type = 'button';
    retry.addEventListener('click', () => {
      gap(part, null);
      void load(part);
    });
    failed.append(retry);
    gap(part, failed);
  };

  /** Loads what is within a view's height of the view. */
  const loadNear = (): void => {
    frame = 0;
    const view = scroller.getBoundingClientRect();
    for (const part of parts) {
      if (part.state !== 'waiting') continue;
      const { top, bottom } = part.body.getBoundingClientRect();
      if (top < view.bottom + view.height && bottom > view.top - view.height) void load(part);
    }
  };
  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(loadNear);
  };
  const scope = new AbortController();
  scroller.addEventListener('scroll', schedule, { passive: true, signal: scope.signal });
  window.addEventListener('resize', schedule, { signal: scope.signal });

  return {
    show(first) {
      shown += 1;
      parts = pageSpans(first.total, first.offset).map(partOf);
      const answered = parts.find(({ from }) => from === first.offset);
      if (answered !== undefined) fill(answered, first.rows);
      for (const body of [...table.tBodies]) body.remove();
      table.append(...parts.map(({ body }) => body));
      schedule();
    },
    repaint() {
      for (const part of parts) if (part.state === 'loaded') fill(part, part.rows);
    },
    reveal(index) {
      const part = parts.find(({ from, count }) => index >= from && index < from + count);
      const row = part?.state === 'loaded' ? part.body.rows[index - part.from] : undefined;
      row?.scrollIntoView({ block: 'center' });
      return row ?? null;
    },
    dispose() {
      shown += 1;
      cancelAnimationFrame(frame);
      scope.abort();
    },
  };
}

/** The heads of a table's columns, each named by its class. */
export function columnHeads(
  columns: readonly (readonly [column: string, title: string])[],
): HTMLTableSectionElement {
  const row = node('tr');
  for (const [column, title] of columns) {
    const cell = node('th', `is-${column}`, title);
    cell.scope = 'col';
    row.append(cell);
  }
  const head = node('thead');
  head.append(row);
  return head;
}

/** The arrow keys step from row to row, each held by the button that opens it. */
export function stepRowsByArrow(table: HTMLTableElement): void {
  table.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...table.querySelectorAll<HTMLElement>('.ranking-open')];
    const at = event.target instanceof HTMLElement ? buttons.indexOf(event.target) : -1;
    const next = buttons[at + (event.key === 'ArrowDown' ? 1 : -1)];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    next.focus();
  });
}

/** The button of a row's main cell. A press anywhere on the row counts as one on it. */
export function openRowButton(row: HTMLTableRowElement, content: Node, open: () => void): HTMLButtonElement {
  const button = node('button', 'ranking-open');
  button.type = 'button';
  button.append(content);
  row.classList.add('is-openable');
  row.addEventListener('click', open);
  return button;
}
