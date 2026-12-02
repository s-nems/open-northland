import type { MapNode, Seat } from '@open-northland/data';
import {
  COMPARISON_RADIUS_HEXES,
  COMPARISON_RADIUS_RANGE,
  type ComparedSeat,
  lowestGoods,
  lowestOf,
  MARKED_SHARE_OF_MEDIAN,
  type StartPlace,
  seatEligibility,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { bcp47Tag, countText, formatMessage, formatNumber } from '../../../../i18n/index.js';
import { createStepper } from '../../../controls/stepper.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { noteLine } from '../../../shell/note.js';
import { seatNaming, seatText } from '../../../shell/seat-ink.js';
import type { PlayersContext } from '../context.js';
import { seatBadge } from '../teams.js';
import { type PlayersView, seatName } from '../view.js';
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

const KEYS = { back: 'compare.back', radius: 'compare.radius' } as const;
/** The key of a seat's row control: the way to its start, or „Postaw start”. */
const seatKey = (seat: Seat): string => `compare.seat.${seat}`;

/** The marks of `rows`: the lowest value of each column and of each deposit's good, where it stands out. */
function marksOf(rows: readonly Measured[]): Marks {
  const columns = new Map<Column, number>();
  for (const column of COLUMNS) {
    if (column === 'deposits') continue;
    const low = lowestOf(rows.map((row) => columnValue(row, column)));
    if (low !== null) columns.set(column, low);
  }
  return { columns, goods: lowestGoods(rows.map((row) => row.surroundings.depositGoods)) };
}
/** Marks of nothing, which the seats no person takes carry. */
const NO_MARKS: Marks = { columns: new Map(), goods: new Map() };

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
  /** The radius the comparison measures within, for the map to draw round each start. */
  readonly reach: (hexes: number) => void;
  /** Select `seat` and show its start, on node `at`, on the map. */
  readonly select: (seat: Seat, at: MapNode) => void;
  /** „Postaw start” of a seat without one. */
  readonly place: (seat: Seat) => void;
  /** „Wróć do listy graczy”. */
  readonly back: () => void;
}

/** The comparison of the starts, shown in place of the stage's columns. */
export interface CompareView {
  readonly element: HTMLElement;
  /** Draw the rows again from the documents and the world in place, keeping the keyboard where it is. */
  refresh(): void;
  /** Put the keyboard on the selected player's row, else on the first row, else on the way back. */
  focusStart(): void;
}

/**
 * „Porównanie startów”: in place of the stage's columns, one row per player, what its
 * start holds and what lies within the radius round it, and the walking route to its nearest rival. The
 * seats a person may take come first; the rest follow under their own heading. The lowest value of a
 * column among the persons' seats carries a warning sign and a word where it stands out; the rest carry
 * none, unless no seat is a person's, when every seat is compared. A row's control selects the player
 * and shows its start on the map, or arms „Postaw start” for a player without one. The radius is a view
 * setting the stage keeps while it lives, never a step. It edits nothing.
 */
export function createCompareView(deps: CompareViewDeps): CompareView {
  const { ctx } = deps;
  const own = ctx.words.players.compare;
  const tag = bcp47Tag();
  const root = element('section', 'editor-compare');
  root.tabIndex = -1;

  const head = element('header', 'editor-compare__head');
  const titles = element('div', '');
  const title = element('h3', 'on-section');
  write(title, own.title);
  const subtitle = element('p', 'editor-note');
  const radiusLine = element('div', 'editor-compare__radius');
  const radiusName = element('span', '');
  write(radiusName, own.radius);
  const radiusHolder = element('span', '');
  radiusLine.append(radiusName, radiusHolder);
  titles.append(title, subtitle, radiusLine);
  let radius: number = COMPARISON_RADIUS_HEXES;
  /** What the radius's last typed number said, kept until the next one. */
  let radiusSaid = '';
  const tools = element('div', 'editor-compare__tools');
  const back = button('on-button on-button--primary', GLYPH.back);
  back.setAttribute(KEY_ATTRIBUTE, KEYS.back);
  back.append(own.back);
  back.addEventListener('click', () => deps.back());
  tools.append(back);
  head.append(titles, tools);

  const body = element('div', 'editor-compare__body');
  const empty = noteLine(own.empty);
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
  const restHeading = element('tr', 'editor-compare__group');
  const restCell = element('th', '');
  restCell.scope = 'colgroup';
  restCell.colSpan = COLUMNS.length + 1;
  write(restCell, own.rest);
  restHeading.append(restCell);
  table.append(thead, tbody);
  const note = element('p', 'editor-note');
  const share = new Intl.NumberFormat(tag, { style: 'percent' }).format(MARKED_SHARE_OF_MEDIAN);
  write(note, formatMessage(own.note, { share }));
  body.append(empty, table, note);
  root.append(head, body);

  const amount = (value: number): string => formatNumber(value);
  const counted = (forms: typeof own.hexes, count: number): string =>
    countText(forms, count, tag, { count: amount(count) });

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
      const player = seatText(ctx.words.shell, rival.seat, seatNaming(view, rival.seat));
      const hexes = counted(own.hexes, rival.hexes);
      return rival.kind === 'walk'
        ? valueCell(hexes, formatMessage(own.rival, { player }), low ? [own.nearest] : [])
        : valueCell(own.noRoute, formatMessage(own.straight, { hexes, player }), []);
    }
    const shown = column === 'room' ? counted(own.room, row.surroundings.room) : amount(value ?? 0);
    return valueCell(shown, '', low ? [own.lowest] : []);
  }

  /** The row of `seat`: its chip and name, which show its start, and its measures or why it has none. */
  function rowOf(view: PlayersView, row: ComparedSeat, marks: Marks, rest: boolean): HTMLElement {
    const line = element('tr', rest ? 'editor-compare__rest' : '');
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
    // A monster people takes no headquarters, so its player is not offered one.
    const monster = entry !== undefined && ctx.choices.isMonster(entry.tribe);
    write(
      text,
      row.state === 'closed' ? own.closed : monster ? ctx.words.players.monster.compare : own.noStart,
    );
    why.append(text);
    if (row.state === 'noStart' && !monster) {
      const place = button('on-button on-button--primary');
      place.setAttribute(KEY_ATTRIBUTE, seatKey(row.seat));
      write(place, own.place);
      place.addEventListener('click', () => deps.place(row.seat));
      why.append(' ', place);
    }
    line.append(why);
    return line;
  }

  function drawRadius(): void {
    write(subtitle, formatMessage(own.subtitle, { radius }));
    radiusHolder.replaceChildren(
      createStepper(ctx.words.players.start, {
        key: KEYS.radius,
        name: own.radius,
        range: COMPARISON_RADIUS_RANGE,
        value: radius,
        enabled: true,
        said: radiusSaid,
        set: (next, said) => {
          radiusSaid = said;
          if (next !== radius) {
            radius = next;
            refresh();
          }
          return null;
        },
      }),
    );
  }

  function refresh(): void {
    const kept = focusedKey(root);
    const view = ctx.read();
    drawRadius();
    deps.reach(radius);
    const rows = deps.comparison.rows(ctx.map.world(), radius);
    const persons = new Set(
      view.script.seats
        .filter((entry) => seatEligibility(view.script, entry).claimable)
        .map((entry) => entry.seat),
    );
    // A map no person plays yet compares every seat, so the marks still help while it is laid out.
    const first = persons.size === 0 ? rows : rows.filter((row) => persons.has(row.seat));
    const rest = persons.size === 0 ? [] : rows.filter((row) => !persons.has(row.seat));
    const marks = marksOf(first.filter((row): row is Measured => row.state === 'measured'));
    setHidden(empty, rows.length > 0);
    setHidden(table, rows.length === 0);
    setHidden(note, rows.length === 0);
    tbody.replaceChildren(
      ...first.map((row) => rowOf(view, row, marks, false)),
      ...(rest.length === 0 ? [] : [restHeading]),
      ...rest.map((row) => rowOf(view, row, NO_MARKS, true)),
    );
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
  };
}
