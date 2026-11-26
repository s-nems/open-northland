import type { Seat } from '@open-northland/data/map-format';
import {
  addSeats,
  freeSeats,
  playerStep,
  SEAT_LIMIT,
  type SeatControl,
  scriptEdit,
  seatControl,
  seatEligibility,
  setControl,
  setSeatName,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE, type PlayersContext } from './context.js';
import { createSeatDetail } from './detail.js';
import { createSeatRow, type RowControl, rowKey, type SeatRow } from './seat-row.js';
import { type PlayersView, seatText } from './view.js';

/** The numbers of players the first question offers (UI.md "Empty state"). Editor design values. */
const PLAYER_COUNTS = [2, 3, 4, 6, 8] as const;
const ADD_KEY = 'roster.add';
const COUNT_KEY_PREFIX = 'roster.count.';

/** The tab „Gracze i starty”. */
export interface RosterTab {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
  /** Select `seat` and hand the keyboard to `control` of its row, or to `key` in its detail. */
  reveal(seat: Seat, focus: { readonly row: RowControl } | { readonly key: string }): void;
  /** Hand the keyboard to the tab's first control: a count of the question, or the first row. */
  focusFirst(): void;
}

/**
 * The tab „Gracze i starty” (UI.md "Gracze i starty"): the question „Ilu graczy?” while the map has no
 * player, else a row per player in number order with a dashed row for each free number between them,
 * „Dodaj gracza”, the count of players a person may take that cannot start, and the selected player's
 * start detail.
 */
export function createRosterTab(ctx: PlayersContext): RosterTab {
  const own = ctx.words.players;
  const lobby = messages().mainMenu.lobby;
  const root = element('div', 'editor-players__roster');
  const question = element('div', 'editor-players__question');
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
  const questionNote = element('p', 'editor-note');
  const kindNote = element('p', 'editor-note');
  question.append(questionTitle, counts, questionNote, kindNote);

  const list = element('ol', 'editor-players__list');
  const foot = element('div', 'editor-players__foot');
  const add = button('on-button editor-players__add', GLYPH.plus);
  add.setAttribute(KEY_ATTRIBUTE, ADD_KEY);
  add.append(own.add);
  add.addEventListener('click', () => addPlayers(1));
  foot.append(add);
  const countLine = element('p', 'editor-note editor-players__countline');
  const roomNote = element('p', 'editor-note');
  const detail = createSeatDetail(ctx, { control: (seat, control) => changeControl(seat, control) });
  const roster = element('div', 'editor-players__body');
  roster.append(list, foot, countLine, roomNote, detail.element);
  root.append(question, roster);

  let selected: Seat | null = null;
  /** The control each player had when it was closed this session, which „Otwórz gracza” gives back. */
  const beforeClosing = new Map<Seat, SeatControl>();
  const rows = new Map<Seat, SeatRow>();
  const gaps = new Map<Seat, HTMLElement>();
  const events = {
    select(seat: Seat, centre: boolean) {
      if (selected !== seat) {
        selected = seat;
        show(ctx.read());
      }
      const start = ctx.read().holdings.get(seat)?.start;
      if (centre && start !== undefined) ctx.centreOn(start.hx, start.hy);
    },
    control: (seat: Seat, control: SeatControl) => changeControl(seat, control),
    name(seat: Seat, typed: string) {
      const edit = setSeatName(ctx.model, seat, typed);
      if (edit.refused !== null) ctx.toast(ctx.words.shell.noFreeId);
      else ctx.commit(edit);
    },
  };

  function addPlayers(count: number): void {
    const view = ctx.read();
    const first = freeSeats(view.script)[0];
    const next = addSeats(view.script, view.kind, count);
    const step =
      count === 1 ? playerStep('addPlayer', { seat: first ?? 0 }) : playerStep('addPlayers', { count });
    ctx.commit(scriptEdit(step, view.script, next));
    if (first !== undefined) reveal(first, { row: 'name' });
  }

  /** Who plays `seat` changes as one undo step; the toast says what else the change did. */
  function changeControl(seat: Seat, control: SeatControl): void {
    const view = ctx.read();
    const entry = view.script.seats.find((row) => row.seat === seat);
    if (entry === undefined) return;
    const before = seatControl(view.script, entry);
    const change = setControl(view.script, view.kind, seat, control);
    if (change.script === view.script) return;
    ctx.commit(scriptEdit(playerStep('control', { seat }), view.script, change.script));
    if (control === 'closed') beforeClosing.set(seat, before);
    else beforeClosing.delete(seat);
    const after = ctx.read();
    const player = seatText(own, after, seat, true);
    if (change.removedPlan !== null && heldLines(change.removedPlan) > 0) {
      ctx.toast(formatMessage(own.toasts.planRemoved, { player, computer: lobby.vacantComputer }), {
        label: ctx.words.shell.undo,
        run: () => ctx.undo(),
      });
    } else if (control === 'closed') ctx.toast(formatMessage(own.toasts.closed, { player }));
    else if (
      after.kind === 'scenario' &&
      !after.script.seats.some((row) => seatControl(after.script, row) === 'human')
    )
      ctx.toast(formatMessage(own.toasts.noPerson, { human: lobby.human }));
  }

  function reveal(seat: Seat, focus: { readonly row: RowControl } | { readonly key: string }): void {
    selected = seat;
    show(ctx.read());
    const key = 'row' in focus ? rowKey(seat, focus.row) : focus.key;
    const target = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`);
    target?.scrollIntoView({ block: 'nearest' });
    target?.focus();
  }

  function show(view: PlayersView): void {
    const seats = [...view.script.seats].sort((a, b) => a.seat - b.seat);
    const empty = seats.length === 0;
    setHidden(question, !empty);
    setHidden(roster, empty);
    write(questionNote, own.empty.note);
    write(
      kindNote,
      view.kind === 'skirmish'
        ? own.empty.skirmish
        : formatMessage(own.empty.scenario, { human: lobby.human, computer: lobby.vacantComputer }),
    );
    if (selected !== null && !seats.some((entry) => entry.seat === selected)) selected = null;

    // Rows are kept per seat, so a redraw leaves the keyboard on the control it was on.
    const order: HTMLElement[] = [];
    const last = seats.at(-1)?.seat ?? -1;
    const listed = new Set(seats.map((entry) => entry.seat));
    for (let seat = 0; seat <= last; seat += 1) {
      const entry = seats.find((each) => each.seat === seat);
      if (entry === undefined) {
        order.push(gap(seat));
        continue;
      }
      const row = rows.get(seat) ?? createSeatRow(ctx, seat, events);
      rows.set(seat, row);
      row.show(view, entry, seat === selected);
      order.push(row.element);
    }
    for (const [seat, row] of rows) {
      if (listed.has(seat)) continue;
      row.element.remove();
      rows.delete(seat);
    }
    if (order.some((node, at) => list.children[at] !== node) || list.children.length !== order.length)
      list.replaceChildren(...order);

    const free = SEAT_LIMIT - seats.length;
    add.disabled = free === 0;
    setTip(add, free === 0 ? own.addFull : '');
    write(countLine, countText(view));
    setHidden(roomNote, view.kind !== 'skirmish');
    write(roomNote, own.skirmishTribe);
    const entry = seats.find((each) => each.seat === selected);
    detail.show(view, entry ?? null, entry === undefined ? undefined : beforeClosing.get(entry.seat));
  }

  function gap(seat: Seat): HTMLElement {
    const held = gaps.get(seat) ?? element('li', 'editor-seat editor-seat--gap');
    gaps.set(seat, held);
    write(held, formatMessage(own.row.gap, { seat }));
    return held;
  }

  /** „Bez miejsca startu: …” for the players a person may take that own no unit, which block play, and
   *  the players in the match beside the closed ones. */
  function countText(view: PlayersView): string {
    const tag = bcp47Tag();
    const persons = view.script.seats.filter((entry) => seatEligibility(view.script, entry).claimable);
    const missing = persons.filter((entry) => !view.holdings.has(entry.seat)).length;
    const closed = view.script.seats.filter((entry) => entry.type === 'none').length;
    const parts: string[] = [];
    if (missing > 0)
      parts.push(formatMessage(pluralForm(missing, own.count.missing, tag), { count: missing }));
    else if (persons.length > 0) parts.push(own.count.started);
    if (closed > 0) {
      const playing = view.script.seats.length - closed;
      parts.push(formatMessage(pluralForm(playing, own.count.inGame, tag), { count: playing, closed }));
    }
    parts.push(own.count.numbers);
    return parts.join(' ');
  }

  return {
    element: root,
    show,
    reveal,
    focusFirst() {
      const first = root.querySelector<HTMLElement>(
        `[${KEY_ATTRIBUTE}^="${COUNT_KEY_PREFIX}"]:not([hidden] *)`,
      );
      const target =
        ctx.read().script.seats.length === 0
          ? first
          : list.querySelector<HTMLElement>('.editor-seat__number');
      target?.focus();
    },
  };
}

/** The lines a plan holds: its conditions, tasks and the lines kept as written. */
function heldLines(plan: {
  readonly conditions: readonly unknown[];
  readonly tasks: readonly unknown[];
  readonly unparsed: readonly unknown[];
}): number {
  return plan.conditions.length + plan.tasks.length + plan.unparsed.length;
}
