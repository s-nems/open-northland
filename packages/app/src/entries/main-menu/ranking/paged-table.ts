import type { ApiResult } from '@open-northland/client-shell/api/client';
import { RANKED_PAGE } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node, textButton } from '../dom.js';
import { lastAsked } from './context.js';
import { failureNotice, waiting } from './notice.js';

/** One answer of a list the server gives a page at a time. */
export interface RowPage<Row> {
  readonly total: number;
  readonly offset: number;
  readonly rows: readonly Row[];
}

type PageAnswer<Row> = Promise<ApiResult<RowPage<Row>>>;

interface Column {
  /** Its class, as `is-<id>`. */
  readonly id: string;
  readonly title: string;
  /** The title is only spoken. */
  readonly untitled?: boolean;
}

interface PagedTableSpec<Row> {
  readonly className: string;
  readonly columns: readonly Column[];
  /** The page at `offset` of the list shown last. */
  readonly load: (offset: number) => PageAnswer<Row>;
  readonly idOf: (row: Row) => string;
  /** `hold` makes the button the keyboard holds the row by. */
  readonly cells: (row: Row, hold: (content: Node) => HTMLButtonElement) => readonly HTMLElement[];
  /** A press anywhere on the row. */
  readonly pick: (row: Row) => void;
  readonly closed: AbortSignal;
}

interface ListWords {
  readonly retry: () => void;
  /** What an empty list says. */
  readonly empty: () => HTMLElement;
}

interface Span {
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
  readonly rows: Map<string, { readonly row: Row; readonly line: HTMLTableRowElement }>;
}

/**
 * A table that reads as one list while its rows come a page at a time: a page not loaded yet holds the
 * height of its rows, so the scroll bar is true from the start, and it loads when it comes near the view.
 * One row of it is chosen.
 */
export function pagedTable<Row>(spec: PagedTableSpec<Row>) {
  const element = node('div', 'ranking-scroll');
  const table = node('table', `ranking-table ${spec.className}`);
  const head = columnHeads(spec.columns);
  table.append(head);
  const questions = lastAsked(spec.closed);
  /** Whether an answer to the list shown now still counts. */
  let current = (): boolean => false;
  let parts: readonly Part<Row>[] = [];
  let chosen: string | null = null;
  /** What stands in place of an empty list, null while there are rows or no answer. */
  let emptied: (() => HTMLElement) | null = null;
  /** The row to bring into view once the table is on the screen and has it. */
  let owed: string | null = null;
  let frame = 0;

  const gap = (part: Part<Row>, content: HTMLElement | null): void => {
    const row = node('tr', 'ranking-gap');
    const cell = node('td');
    cell.colSpan = spec.columns.length;
    row.style.setProperty('--rows', String(part.count));
    if (content !== null) cell.append(content);
    row.append(cell);
    part.body.replaceChildren(row);
  };
  const mark = (id: string, line: HTMLElement): void => {
    line.classList.toggle('is-chosen', id === chosen);
    line.querySelector('.ranking-open')?.setAttribute('aria-current', String(id === chosen));
  };
  const lineOf = (row: Row): HTMLTableRowElement => {
    const line = node('tr');
    const hold = (content: Node): HTMLButtonElement => {
      const button = node('button', 'ranking-open');
      button.type = 'button';
      button.append(content);
      return button;
    };
    line.append(...spec.cells(row, hold));
    line.addEventListener('click', () => spec.pick(row));
    mark(spec.idOf(row), line);
    return line;
  };
  const fill = (part: Part<Row>, rows: readonly Row[]): void => {
    part.state = 'loaded';
    for (const row of rows.slice(0, part.count)) part.rows.set(spec.idOf(row), { row, line: lineOf(row) });
    part.body.replaceChildren(...[...part.rows.values()].map(({ line }) => line));
  };
  const find = (id: string) => {
    for (const { rows } of parts) {
      const found = rows.get(id);
      if (found !== undefined) return found;
    }
    return null;
  };

  const load = async (part: Part<Row>): Promise<void> => {
    const counts = current;
    part.state = 'loading';
    const answer = await spec.load(part.from);
    if (!counts()) return;
    if (answer.ok) {
      fill(part, answer.value.rows);
      schedule();
      return;
    }
    part.state = 'failed';
    const copy = messages().ranking.failures;
    const failed = node('div', 'ranking-gap__failed', copy.part);
    const retry = (): void => {
      gap(part, null);
      void load(part);
    };
    failed.append(textButton('main-menu__ghost', copy.retry, retry));
    gap(part, failed);
  };
  /** Loads what is within a view's height of the view. */
  const loadNear = (): void => {
    frame = 0;
    const view = element.getBoundingClientRect();
    for (const part of parts) {
      if (part.state !== 'waiting') continue;
      const { top, bottom } = part.body.getBoundingClientRect();
      if (top < view.bottom + view.height && bottom > view.top - view.height) void load(part);
    }
  };
  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(loadNear);
  };
  element.addEventListener('scroll', schedule, { passive: true, signal: spec.closed });
  window.addEventListener('resize', schedule, { signal: spec.closed });
  spec.closed.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
  table.addEventListener('keydown', stepByArrow);

  const show = (first: RowPage<Row>): void => {
    parts = pageSpans(first.total, first.offset).map((span): Part<Row> => {
      const part: Part<Row> = { ...span, body: node('tbody'), state: 'waiting', rows: new Map() };
      if (span.from === first.offset) fill(part, first.rows);
      else gap(part, null);
      return part;
    });
    table.replaceChildren(head, ...parts.map(({ body }) => body));
    if (!element.contains(table)) element.replaceChildren(table);
    element.scrollTop = 0;
    schedule();
  };
  /** Pays {@link owed} where it can be, and loads what the view then stands at. */
  const settle = (): void => {
    if (!element.checkVisibility()) return;
    const line = owed === null ? undefined : find(owed)?.line;
    if (line !== undefined) {
      owed = null;
      const box = line.getBoundingClientRect();
      const hidden =
        box.top < head.getBoundingClientRect().bottom || box.bottom > element.getBoundingClientRect().bottom;
      if (hidden) line.scrollIntoView({ block: 'center' });
    }
    schedule();
  };

  return {
    element,
    /** Shows the list whose first answer is on its way, which may be any page of it. The rows of before stay,
     *  dimmed, until it is here. Null when it did not come or another was asked for meanwhile. */
    async show(answer: PageAnswer<Row>, { retry, empty }: ListWords): Promise<RowPage<Row> | null> {
      const counts = questions.ask();
      current = counts;
      if (!element.contains(table)) element.replaceChildren(waiting());
      element.setAttribute('aria-busy', 'true');
      const told = await answer;
      if (!counts()) return null;
      element.removeAttribute('aria-busy');
      emptied = told.ok && told.value.total === 0 ? empty : null;
      if (told.ok && told.value.total > 0) {
        show(told.value);
        return told.value;
      }
      parts = [];
      element.replaceChildren(told.ok ? empty() : failureNotice(told.error, retry));
      return told.ok ? told.value : null;
    },
    /** Says anew what an empty list says. */
    repaintEmpty(): void {
      if (emptied !== null) element.replaceChildren(emptied());
    },
    /** The row with this id, null while it is not loaded. */
    rowOf: (id: string): Row | null => find(id)?.row ?? null,
    choose(id: string | null): void {
      chosen = id;
      for (const { rows } of parts) for (const [each, { line }] of rows) mark(each, line);
    },
    /** Brings a loaded row to the middle of the view unless it is in it, at once or when the table is next on
     *  the screen. */
    reveal(id: string): void {
      owed = find(id) === null ? null : id;
      settle();
    },
    /** To be called when the table came on the screen. */
    settle,
  };
}

/** The heads of the columns. */
function columnHeads(columns: readonly Column[]): HTMLTableSectionElement {
  const row = node('tr');
  for (const { id, title, untitled = false } of columns) {
    const cell = node('th', `is-${id}`, untitled ? '' : title);
    cell.scope = 'col';
    if (untitled) cell.setAttribute('aria-label', title);
    row.append(cell);
  }
  const head = node('thead');
  head.append(row);
  return head;
}

/** The arrow keys step from row to row, each held by its button. */
function stepByArrow(event: KeyboardEvent): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  if (!(event.currentTarget instanceof HTMLElement) || !(event.target instanceof HTMLElement)) return;
  const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('.ranking-open')];
  const at = buttons.indexOf(event.target);
  const next = buttons[at + (event.key === 'ArrowDown' ? 1 : -1)];
  if (at < 0 || next === undefined) return;
  event.preventDefault();
  next.focus();
}
