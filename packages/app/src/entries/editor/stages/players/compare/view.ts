import type { Seat } from '@open-northland/data/map-format';
import {
  COMPARISON_RADIUS_HEXES,
  type ComparedSeat,
  lowestGoods,
  lowestOf,
  MARKED_SHARE_OF_MEDIAN,
  type StartNode,
  type StartPlace,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { PaneState } from '../../../shell/layout.js';
import type { PlayersContext } from '../context.js';
import { seatBadge } from '../teams.js';
import { type PlayersView, seatName, seatText } from '../view.js';
import type { StartComparison } from './rows.js';
import './compare.css';

/** The measured columns, in the table's order. */
const COLUMNS = [
  'people',
  'buildings',
  'goods',
  'room',
  'trees',
  'stone',
  'deposits',
  'fish',
  'rival',
] as const;
type Column = (typeof COLUMNS)[number];
type Measured = Extract<ComparedSeat, { readonly state: 'measured' }>;
/** What the table marks: the value of each column, and of the deposits each good's units apart. */
interface Marks {
  readonly columns: ReadonlyMap<Column, number>;
  readonly goods: ReadonlyMap<string, number>;
}

const KEYS = { back: 'compare.back', pane: 'compare.pane' } as const;
/** The key of a seat's row control: the way to its start, or „Postaw start”. */
const seatKey = (seat: Seat): string => `compare.seat.${seat}`;

/** The value a column compares of a measured seat; null where it has none, as a start without a rival.
 *  The deposits are compared by good, not by their sum. */
function columnValue(row: Measured, column: Exclude<Column, 'deposits'>): number | null {
  switch (column) {
    case 'people':
    case 'buildings':
    case 'goods':
      return row.contents[column];
    case 'rival':
      return row.rival.kind === 'walk' ? row.rival.hexes : null;
    default:
      return row.surroundings[column];
  }
}

export interface CompareViewDeps {
  readonly ctx: PlayersContext;
  readonly comparison: StartComparison;
  /** The player the roster holds selected, whose row is marked. */
  readonly selected: () => Seat | null;
  /** Select `seat` and show its start, on node `at`, on the map pane. */
  readonly select: (seat: Seat, at: StartNode) => void;
  /** „Postaw start” of a seat without one. */
  readonly place: (seat: Seat) => void;
  /** „Wróć do listy graczy”. */
  readonly back: () => void;
  readonly togglePane: () => void;
}

/** The comparison of the starts, shown in place of the stage's tabs. */
export interface CompareView {
  readonly element: HTMLElement;
  /** Draw the rows again from the documents and the world in place, keeping the keyboard where it is. */
  refresh(): void;
  /** Put the keyboard on the selected player's row, else on the first row, else on the way back. */
  focusStart(): void;
  setPane(state: PaneState): void;
}

/**
 * „Porównanie startów” (UI.md "Porównanie startów"): the wide layout with one row per player, what its
 * start holds and what lies round it, and the walking route to its nearest rival. The lowest value of a
 * column carries a warning sign and a word where the values differ. A row's control selects the player
 * and shows its start on the map, or arms „Postaw start” for a player without one. It edits nothing.
 */
export function createCompareView(deps: CompareViewDeps): CompareView {
  const { ctx } = deps;
  const own = ctx.words.players.compare;
  const tag = bcp47Tag();
  const numbers = new Intl.NumberFormat(tag);
  const root = element('section', 'editor-compare');
  root.tabIndex = -1;

  const head = element('header', 'editor-compare__head');
  const titles = element('div', '');
  const title = element('h3', 'on-section');
  write(title, own.title);
  const subtitle = element('p', 'editor-note');
  write(subtitle, formatMessage(own.subtitle, { radius: COMPARISON_RADIUS_HEXES }));
  titles.append(title, subtitle);
  const tools = element('div', 'editor-compare__tools');
  const pane = button('on-button', GLYPH.map);
  pane.setAttribute(KEY_ATTRIBUTE, KEYS.pane);
  const paneLabel = element('span', '');
  pane.append(paneLabel);
  pane.addEventListener('click', () => deps.togglePane());
  const back = button('on-button on-button--primary', GLYPH.back);
  back.setAttribute(KEY_ATTRIBUTE, KEYS.back);
  back.append(own.back);
  back.addEventListener('click', () => deps.back());
  tools.append(pane, back);
  head.append(titles, tools);

  const body = element('div', 'editor-compare__body');
  const empty = element('p', 'editor-note');
  write(empty, own.empty);
  const table = element('table', 'editor-compare__table');
  const headRow = element('tr', '');
  const playerHead = element('th', '');
  playerHead.scope = 'col';
  write(playerHead, own.player);
  headRow.append(playerHead);
  for (const column of COLUMNS) {
    const cell = element('th', '');
    cell.scope = 'col';
    write(cell, own.columns[column]);
    setTip(cell, own.tips[column]);
    headRow.append(cell);
  }
  const thead = element('thead', '');
  thead.append(headRow);
  const tbody = element('tbody', '');
  table.append(thead, tbody);
  const note = element('p', 'editor-note');
  const share = new Intl.NumberFormat(tag, { style: 'percent' }).format(MARKED_SHARE_OF_MEDIAN);
  write(note, formatMessage(own.note, { share }));
  body.append(empty, table, note);
  root.append(head, body);

  const amount = (value: number): string => numbers.format(value);
  const counted = (forms: typeof own.hexes, count: number): string =>
    formatMessage(pluralForm(count, forms, tag), { count: amount(count) });

  /** A cell's value, its line under it and its marks, each a warning sign with its words. */
  function valueCell(main: string, detail: string, marks: readonly string[]): HTMLTableCellElement {
    const cell = element('td', '');
    const value = element('b', '');
    write(value, main);
    cell.append(value);
    if (detail !== '') {
      const line = element('small', '');
      write(line, detail);
      cell.append(line);
    }
    if (marks.length > 0) cell.dataset.low = 'true';
    for (const words of marks) {
      const mark = element('span', 'editor-compare__low');
      mark.innerHTML = GLYPH.warning;
      mark.append(words);
      cell.append(mark);
    }
    return cell;
  }

  /** The deposits' cell: their sum, each good's units, and a mark on each good the seat holds least of
   *  or none of. */
  function depositsCell(row: Measured, goods: ReadonlyMap<string, number>): HTMLTableCellElement {
    const held = row.surroundings.depositGoods;
    const detail = [...held]
      .sort((a, b) => b[1] - a[1])
      .map(([good, units]) => formatMessage(own.good, { good, units: amount(units) }))
      .join(own.goodsJoiner);
    const marks = [...goods].flatMap(([good, lowest]) =>
      (held.get(good) ?? 0) === lowest
        ? [formatMessage(lowest === 0 ? own.goodMissing : own.goodLowest, { good })]
        : [],
    );
    return valueCell(amount(row.surroundings.deposits), detail, marks);
  }

  /** A measured seat's cell of `column`, which names its column. */
  function measuredCell(view: PlayersView, row: Measured, marks: Marks, column: Column): HTMLElement {
    const cell = columnCell(view, row, marks, column);
    cell.dataset.column = column;
    return cell;
  }

  function columnCell(view: PlayersView, row: Measured, marks: Marks, column: Column): HTMLElement {
    if (column === 'deposits') return depositsCell(row, marks.goods);
    const value = columnValue(row, column);
    const low = value !== null && marks.columns.get(column) === value;
    if (column === 'rival') {
      const { rival } = row;
      if (rival.kind === 'none') return valueCell(own.noRival, '', []);
      const player = seatText(ctx.words.players, view, rival.seat);
      const hexes = counted(own.hexes, rival.hexes);
      return rival.kind === 'walk'
        ? valueCell(hexes, formatMessage(own.rival, { player }), low ? [own.nearest] : [])
        : valueCell(own.noRoute, formatMessage(own.straight, { hexes, player }), []);
    }
    const shown = column === 'room' ? counted(own.room, row.surroundings.room) : amount(value ?? 0);
    return valueCell(shown, '', low ? [own.lowest] : []);
  }

  /** The row of `seat`: its chip and name, which show its start, and its measures or why it has none. */
  function rowOf(view: PlayersView, row: ComparedSeat, marks: Marks): HTMLElement {
    const line = element('tr', '');
    line.dataset.seat = String(row.seat);
    const selected = deps.selected() === row.seat;
    if (selected) line.setAttribute('aria-current', 'true');
    const entry = view.script.seats.find((each) => each.seat === row.seat);
    // A closed seat's start is shown where its headquarters stands, though the match has none.
    const headquarters = view.starts.get(row.seat)?.headquarters;
    const start: StartPlace | undefined =
      row.state === 'measured'
        ? row.start
        : headquarters === undefined
          ? undefined
          : { at: { hx: headquarters.hx, hy: headquarters.hy }, by: 'headquarters' };
    const who = element('th', '');
    who.scope = 'row';
    const name = entry === undefined ? '' : seatName(view, entry);
    if (start === undefined) {
      const label = element('span', 'editor-compare__who');
      label.append(seatBadge(view, row.seat), name);
      who.append(label);
    } else {
      const pick = button('editor-compare__pick');
      pick.setAttribute(KEY_ATTRIBUTE, seatKey(row.seat));
      pick.append(seatBadge(view, row.seat), name);
      setTip(pick, own.pick);
      pick.addEventListener('click', () => deps.select(row.seat, start.at));
      const at = element('small', '');
      const position = start.by === 'headquarters' ? own.position : own.unitsPosition;
      write(at, formatMessage(position, { hx: start.at.hx, hy: start.at.hy }));
      who.append(pick, at);
    }
    line.append(who);
    if (row.state === 'measured') {
      line.append(...COLUMNS.map((column) => measuredCell(view, row, marks, column)));
      return line;
    }
    const why = element('td', 'editor-compare__why');
    why.colSpan = COLUMNS.length;
    const text = element('span', '');
    write(text, row.state === 'closed' ? own.closed : own.noStart);
    why.append(text);
    if (row.state === 'noStart') {
      const place = button('on-button on-button--primary');
      place.setAttribute(KEY_ATTRIBUTE, seatKey(row.seat));
      write(place, own.place);
      place.addEventListener('click', () => deps.place(row.seat));
      why.append(' ', place);
    }
    line.append(why);
    return line;
  }

  function refresh(): void {
    const kept = focusedKey(root);
    const view = ctx.read();
    const rows = deps.comparison.rows(ctx.map.world());
    const measured = rows.filter((row): row is Measured => row.state === 'measured');
    const columns = new Map<Column, number>();
    for (const column of COLUMNS) {
      if (column === 'deposits') continue;
      const low = lowestOf(measured.map((row) => columnValue(row, column)));
      if (low !== null) columns.set(column, low);
    }
    const marks = { columns, goods: lowestGoods(measured.map((row) => row.surroundings.depositGoods)) };
    setHidden(empty, rows.length > 0);
    setHidden(table, rows.length === 0);
    setHidden(note, rows.length === 0);
    tbody.replaceChildren(...rows.map((row) => rowOf(view, row, marks)));
    if (kept !== null) focusKey(root, kept, back);
  }

  return {
    element: root,
    refresh,
    focusStart() {
      const seat = deps.selected();
      const first = tbody.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`);
      const chosen =
        seat === null ? null : root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${seatKey(seat)}"]`);
      (chosen ?? first ?? back).focus();
    },
    setPane(state) {
      write(paneLabel, state === 'open' ? ctx.words.shell.hideMap : ctx.words.shell.showMap);
    },
  };
}
