import type { Seat } from '@open-northland/data/map-format';
import { addSeats, freeSeats, playerStep, SEAT_LIMIT, scriptEdit } from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { keyboardFocusWithin, lineWalk } from '../../shell/keys.js';
import { countedLabel, type PlayersContext } from './context.js';
import { createSeatRow, rowKey, type SeatRow } from './seat-row.js';
import type { PlayersView } from './view.js';

/** The numbers of players the first question offers. Editor design values. */
const PLAYER_COUNTS = [2, 3, 4, 6, 8] as const;
const ADD_KEY = 'roster.add';
const COUNT_KEY_PREFIX = 'roster.count.';
/** The list's row of what belongs to every player, and its key. */
export const WHOLE_MAP = 'map';
const WHOLE_MAP_KEY = 'roster.map';
/** The keys that move from the list into what is selected. */
const ENTER_KEY = 'Enter';
const INTO_KEY = 'ArrowRight';

/** What the list selects: a player, or what belongs to all of them. */
export type Selection = Seat | typeof WHOLE_MAP;

export interface RosterEvents {
  /** The author selected a row. */
  select(selection: Selection): void;
  /** Enter or the right arrow on the list: the keyboard moves into what is selected. */
  enter(): void;
  /** A new player `seat` stands in the list. */
  added(seat: Seat): void;
}

/** The list of players, the stage's left column. */
export interface Roster {
  readonly element: HTMLElement;
  /** „Ilu graczy?”, which the stage shows in place of its columns while the map has no player. */
  readonly question: HTMLElement;
  /** Draw the list; `armed` is the seat whose start the map waits for, `warned` whether what belongs to
   *  every player holds something to put right. */
  show(view: PlayersView, selected: Selection, armed: Seat | null, warned: boolean): void;
  /** Hand the keyboard to the row of `selection`. */
  focus(selection: Selection): void;
  /** Hand the keyboard to the first count of the question. */
  focusQuestion(): void;
}

/**
 * The list of players: its title with how many there are and „Dodaj gracza”, then one list of options,
 * „Cała mapa” first and a row per player in number order with a dashed row for each free number between
 * them. The list is one tab stop: the arrows, Home and End walk and select its rows once the keyboard
 * put the focus there, and Enter or the right arrow moves into what is selected. Selecting a row never
 * scrolls anything but the list itself. While the map has no player the stage shows „Ilu graczy?”.
 */
export function createRoster(ctx: PlayersContext, events: RosterEvents): Roster {
  const own = ctx.words.players;
  const lobby = messages().mainMenu.lobby;
  const question = element('div', 'editor-stage__body editor-players__question');
  const questionTitle = element('h3', 'editor-players__ask');
  write(questionTitle, own.empty.question);
  const counts = element('div', 'editor-players__counts');
  for (const count of PLAYER_COUNTS) {
    const tile = button('on-button editor-players__tile');
    tile.setAttribute(KEY_ATTRIBUTE, `${COUNT_KEY_PREFIX}${count}`);
    write(tile, String(count));
    tile.setAttribute(
      'aria-label',
      formatMessage(pluralForm(count, own.empty.countLabel, bcp47Tag()), { count }),
    );
    tile.addEventListener('click', () => addPlayers(count));
    counts.append(tile);
  }
  const kindNote = element('p', 'editor-note');
  question.append(questionTitle, counts, kindNote);

  const root = element('div', 'editor-players__roster');
  const head = element('header', 'editor-players__rosterhead');
  const title = element('div', '');
  const add = button('on-button on-button--primary editor-players__add', GLYPH.plus);
  add.setAttribute(KEY_ATTRIBUTE, ADD_KEY);
  add.append(own.add);
  add.addEventListener('click', () => addPlayers(1));
  head.append(title, add);
  const list = element('ol', 'editor-players__list');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', own.list.label);
  const whole = element('li', 'editor-seat editor-seat--map');
  whole.setAttribute('role', 'option');
  whole.setAttribute(KEY_ATTRIBUTE, WHOLE_MAP_KEY);
  const wholeIcon = element('span', 'editor-seat__icon');
  wholeIcon.innerHTML = GLYPH.map;
  const wholeText = element('span', 'editor-seat__text');
  const wholeName = element('b', 'editor-seat__name');
  write(wholeName, own.list.map);
  const wholeFacts = element('small', 'editor-seat__facts');
  wholeText.append(wholeName, wholeFacts);
  const wholeState = element('span', 'editor-seat__state');
  wholeState.innerHTML = GLYPH.warning;
  setAttribute(wholeState, 'data-warning', 'true');
  whole.append(wholeIcon, wholeText, wholeState);
  whole.addEventListener('click', () => events.select(WHOLE_MAP));
  root.append(head, list);

  const rows = new Map<Seat, SeatRow>();
  const gaps = new Map<Seat, HTMLElement>();
  /** The rows the keyboard walks, in list order. */
  let walked: readonly { readonly selection: Selection; readonly element: HTMLElement }[] = [];
  let selected: Selection = WHOLE_MAP;

  const keyboardFocused = keyboardFocusWithin(list);
  list.addEventListener('keydown', (event) => {
    // After a click the arrows stay the map's; Enter moves in either way.
    const byKeyboard = keyboardFocused(event);
    if (event.key === ENTER_KEY || (byKeyboard && event.key === INTO_KEY)) {
      event.preventDefault();
      events.enter();
      return;
    }
    if (!byKeyboard) return;
    const at = walked.findIndex((row) => row.selection === selected);
    const to = lineWalk(event.key, at, walked.length);
    const next = to === null ? undefined : walked[to];
    if (next === undefined) return;
    event.preventDefault();
    if (next.selection !== selected) events.select(next.selection);
    next.element.focus();
  });

  function addPlayers(count: number): void {
    const view = ctx.read();
    const first = freeSeats(view.script)[0];
    const next = addSeats(view.script, view.kind, count);
    const step =
      count === 1 ? playerStep('addPlayer', { seat: first ?? 0 }) : playerStep('addPlayers', { count });
    ctx.commit(scriptEdit(step, view.script, next));
    if (first !== undefined) events.added(first);
  }

  function gap(seat: Seat): HTMLElement {
    const held = gaps.get(seat) ?? element('li', 'editor-seat editor-seat--gap');
    gaps.set(seat, held);
    held.setAttribute('role', 'presentation');
    write(held, formatMessage(own.row.gap, { seat }));
    return held;
  }

  return {
    element: root,
    question,
    show(view, selection, armed, warned) {
      selected = selection;
      const seats = [...view.script.seats].sort((a, b) => a.seat - b.seat);
      write(
        kindNote,
        view.kind === 'skirmish'
          ? own.empty.skirmish
          : formatMessage(own.empty.scenario, { human: lobby.human, computer: lobby.vacantComputer }),
      );
      title.replaceChildren(countedLabel(own.name, seats.length));

      setAttribute(whole, 'aria-selected', String(selection === WHOLE_MAP));
      whole.tabIndex = selection === WHOLE_MAP ? 0 : -1;
      write(wholeFacts, view.kind === 'scenario' ? own.list.mapScenario : own.list.mapSkirmish);
      setHidden(wholeState, !warned);

      // Rows are kept per seat, so a redraw leaves the keyboard on the row it was on.
      const order: HTMLElement[] = [whole];
      const options: { selection: Selection; element: HTMLElement }[] = [
        { selection: WHOLE_MAP, element: whole },
      ];
      const last = seats.at(-1)?.seat ?? -1;
      const listed = new Set(seats.map((entry) => entry.seat));
      for (let seat = 0; seat <= last; seat += 1) {
        const entry = seats.find((each) => each.seat === seat);
        if (entry === undefined) {
          order.push(gap(seat));
          continue;
        }
        const row = rows.get(seat) ?? createSeatRow(ctx, seat, () => events.select(seat));
        rows.set(seat, row);
        row.show(view, entry, seat === selection, seat === armed);
        order.push(row.element);
        options.push({ selection: seat, element: row.element });
      }
      walked = options;
      for (const [seat, row] of rows) {
        if (listed.has(seat)) continue;
        row.element.remove();
        rows.delete(seat);
      }
      if (order.some((node, at) => list.children[at] !== node) || list.children.length !== order.length)
        list.replaceChildren(...order);

      const full = seats.length >= SEAT_LIMIT;
      add.disabled = full;
      setTip(add, full ? own.addFull : '');
    },
    focus(selection) {
      const key = selection === WHOLE_MAP ? WHOLE_MAP_KEY : rowKey(selection, 'number');
      list.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`)?.focus();
    },
    focusQuestion() {
      counts.querySelector<HTMLElement>('button')?.focus();
    },
  };
}
