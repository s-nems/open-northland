import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  roomOffers,
  type SeatControl,
  seatEligibility,
  shownControl,
  teamOf,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../hud/dom/icons.js';
import { element, setAttribute, setStyleVar, setTip, write } from '../../../hud/dom/parts/dom.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { seatChipOf, seatColourName } from '../../shell/seat-ink.js';
import type { PlayersContext } from './context.js';
import { contentName, type PlayersView, seatName } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The controls of a player the keyboard can be handed to: its row of the list (`number`), and in its
 *  detail its name, colour, tribe, control, the room's offers (`computer`, `empty`) and team, and the
 *  button that deletes it. */
export type RowControl =
  | 'number'
  | 'name'
  | 'colour'
  | 'tribe'
  | 'control'
  | 'computer'
  | 'empty'
  | 'team'
  | 'remove';

/** The key of a player's control. */
export const rowKey = (seat: Seat, control: RowControl): string => `seat.${seat}.${control}`;

/** One player's row of the list. */
export interface SeatRow {
  readonly element: HTMLElement;
  /** Draw the row; `selected` while the detail shows the player, `armed` while the map waits for its
   *  start. */
  show(view: PlayersView, entry: SeatEntry, selected: boolean, armed: boolean): void;
}

/** The words of each control, the lobby's for those the lobby shows. */
export function controlName(ctx: Pick<PlayersContext, 'words'>, control: SeatControl): string {
  const lobby = messages().mainMenu.lobby;
  const own = ctx.words.players.controls;
  switch (control) {
    case 'human':
      return lobby.human;
    case 'computer':
      return lobby.vacantComputer;
    case 'mapAi':
      return lobby.vacantMapAi;
    case 'room':
      return own.room;
    case 'closed':
      return own.closed;
    case 'idle':
      return lobby.vacantIdle;
  }
}

/** Who may take a seat that the room decides: a person, and the computer or nobody where the map lets
 *  the room give the seat to them. */
function roomWho(ctx: Pick<PlayersContext, 'words'>, script: ScriptDocument, entry: SeatEntry): string {
  const who = ctx.words.players.controls.who;
  const offers = roomOffers(script, entry);
  if (offers === null) return controlName(ctx, 'room');
  if (offers.computer) return offers.empty ? who.all : who.computer;
  return offers.empty ? who.empty : who.person;
}

/**
 * A player's row of the list: the number on its lobby colour, its name, and under it its tribe, who
 * plays it (for the room's choice, who may take it) and its team; at the end „bez startu” with a warning where a person may take it and it owns
 * no unit, or that it is closed. A closed player's row has a dashed edge and a crossed number. The row is an
 * option of the list: a press selects the player.
 */
export function createSeatRow(ctx: PlayersContext, seat: Seat, select: () => void): SeatRow {
  const own = ctx.words.players;
  const row = element('li', 'editor-seat');
  row.dataset.seat = String(seat);
  row.setAttribute('role', 'option');
  row.setAttribute(KEY_ATTRIBUTE, rowKey(seat, 'number'));
  const number = element('span', 'editor-seat__number');
  const text = element('span', 'editor-seat__text');
  const name = element('b', 'editor-seat__name');
  const facts = element('small', 'editor-seat__facts');
  text.append(name, facts);
  const state = element('span', 'editor-seat__state');
  row.append(number, text, state);
  row.addEventListener('click', select);

  return {
    element: row,
    show(view, entry, selected, armed) {
      const reads = shownControl(view.script, view.kind, entry);
      const closed = reads === 'closed';
      const chip = seatChipOf(entry.color);
      setStyleVar(number, '--editor-seat-fill', chip.fill);
      setStyleVar(number, '--editor-seat-ink', chip.ink);
      write(number, String(seat));
      setTip(
        number,
        formatMessage(closed ? own.row.numberClosed : own.row.number, {
          seat,
          colour: seatColourName(entry.color),
        }),
      );
      setAttribute(row, 'aria-selected', String(selected));
      setAttribute(row, 'data-closed', String(closed));
      setAttribute(row, 'data-armed', String(armed));
      row.tabIndex = selected ? 0 : -1;

      write(name, seatName(view, entry));
      const team = teamOf(view.teams, seat);
      write(
        facts,
        [
          contentName(ctx.words, ctx.choices, 'tribe', entry.tribe),
          // A closed player says so at the end of its row.
          ...(closed ? [] : [reads === 'room' ? roomWho(ctx, view.script, entry) : controlName(ctx, reads)]),
          ...(team === undefined
            ? []
            : [formatMessage(messages().mainMenu.lineup.team, { n: view.teams.indexOf(team) + 1 })]),
        ].join(own.list.joiner),
      );

      // A seat a person may take needs a unit to start with, a headquarters or not; the map's own
      // computer may start with none.
      const needsStart = !view.holdings.has(seat) && !closed && seatEligibility(view.script, entry).claimable;
      state.innerHTML = closed ? GLYPH.lock : needsStart ? GLYPH.warning : '';
      state.append(closed ? own.teams.closedTag : needsStart ? own.row.noStart : '');
      setAttribute(state, 'data-warning', String(needsStart));
    },
  };
}
