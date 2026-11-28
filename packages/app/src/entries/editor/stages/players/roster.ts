import type { Seat } from '@open-northland/data/map-format';
import {
  addSeats,
  freeSeats,
  isBlankPlan,
  playerStep,
  type ReopenedType,
  reopenSeat,
  SEAT_LIMIT,
  scriptEdit,
  seatControl,
  seatEligibility,
  setControl,
  setSeatName,
  type WrittenControl,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import type { PlayersContext } from './context.js';
import { createSeatDetail } from './detail.js';
import type { StartPlacing } from './placing.js';
import { removeSeat } from './remove.js';
import { controlName, createSeatRow, type RowControl, rowKey, type SeatRow } from './seat-row.js';
import { type PlayersView, seatText } from './view.js';

/** The numbers of players the first question offers (UI.md "Empty state"). Editor design values. */
const PLAYER_COUNTS = [2, 3, 4, 6, 8] as const;
const ADD_KEY = 'roster.add';
/** The key of „Porównanie startów”, where the keyboard returns from the comparison. */
export const COMPARE_KEY = 'roster.compare';
/** The key of the link to the rules with a field left empty. */
const UNFILLED_KEY = 'roster.unfilled';
const COUNT_KEY_PREFIX = 'roster.count.';

/** The tab „Gracze i starty”. */
export interface RosterTab {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
  /** The selected player, whose start is ringed on the map; null for none. */
  selected(): Seat | null;
  /** Select `seat` and hand the keyboard to `control` of its row, or to `key` in its detail. */
  reveal(seat: Seat, focus: { readonly row: RowControl } | { readonly key: string }): void;
  /** Hand the keyboard to the tab's first control: a count of the question, or the first row. */
  focusFirst(): void;
  /** Select `seat`, whose start the map rings, the keyboard left where it is. */
  select(seat: Seat): void;
}

/**
 * The tab „Gracze i starty” (UI.md "Gracze i starty"): the question „Ilu graczy?” while the map has no
 * player, else a row per player in number order with a dashed row for each free number between them,
 * „Dodaj gracza”, the count of players a person may take that cannot start, and the selected player's
 * start detail.
 */
export function createRosterTab(
  ctx: PlayersContext,
  placing: StartPlacing,
  scale: () => number,
  selectionChanged: () => void,
): RosterTab {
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
  const full = element('span', 'editor-note');
  write(full, own.addFull);
  const compare = button('on-button');
  compare.setAttribute(KEY_ATTRIBUTE, COMPARE_KEY);
  write(compare, own.compare.open);
  compare.addEventListener('click', () => ctx.openCompare());
  foot.append(add, full, compare);
  const countLine = element('p', 'editor-note editor-players__countline');
  // While rules hold an empty field, a standing line leads to them.
  const unfilled = element('p', 'editor-note');
  const unfilledText = element('span', '');
  const unfilledLink = button('editor-players__link');
  unfilledLink.setAttribute(KEY_ATTRIBUTE, UNFILLED_KEY);
  unfilledLink.addEventListener('click', () => ctx.openUnfilled());
  unfilled.append(unfilledText, ' ', unfilledLink);
  const roomNote = element('p', 'editor-note');
  const detail = createSeatDetail(ctx, placing, scale, {
    reopen(seat) {
      reopen(seat);
      // The note and its button go with the closed state: the keyboard moves to the control it set.
      reveal(seat, { row: 'control' });
    },
  });
  const roster = element('div', 'editor-players__body');
  roster.append(list, foot, countLine, unfilled, roomNote, detail.element);
  root.append(question, roster);

  let selected: Seat | null = null;
  const undo = { label: ctx.words.shell.undo, run: () => ctx.undo() };
  /** The type each player had when it was closed this session, which „Otwórz gracza” gives back. */
  const beforeClosing = new Map<Seat, ReopenedType>();
  const rows = new Map<Seat, SeatRow>();
  const gaps = new Map<Seat, HTMLElement>();
  const events = {
    select(seat: Seat, how: { readonly reveal: boolean; readonly centre: boolean }) {
      selectSeat(seat);
      if (how.reveal) detail.element.scrollIntoView({ block: 'nearest' });
      const start = ctx.read().starts.get(seat)?.headquarters;
      if (how.centre && start !== undefined) ctx.centreOn(start.hx, start.hy);
    },
    control: (seat: Seat, control: WrittenControl) => changeControl(seat, control),
    place(seat: Seat) {
      if (placing.armed() === seat) ctx.map.cancel();
      else placing.arm(seat);
    },
    armed: () => placing.armed(),
    name(seat: Seat, typed: string): string | null {
      const edit = setSeatName(ctx.model, ctx.scope.subMap, seat, typed);
      if (edit.refused !== null) return ctx.words.shell.noFreeId;
      ctx.commit(edit);
      return null;
    },
    remove(seat: Seat) {
      if (placing.armed() === seat) ctx.map.cancel();
      removeSeat(ctx, scale(), seat, {
        done: () => removed(seat),
        back: () => focusKey(root, rowKey(seat, 'remove'), root),
      });
    },
  };

  function selectSeat(seat: Seat): void {
    if (selected === seat) return;
    selected = seat;
    show(ctx.read());
    selectionChanged();
  }

  /** After `seat` went: the keyboard goes to the next player's row, else the one before, else to the
   *  question that asks for players. */
  function removed(seat: Seat): void {
    const seats = ctx.read().script.seats.map((entry) => entry.seat);
    const next = seats.find((each) => each > seat) ?? seats.filter((each) => each < seat).at(-1);
    if (next === undefined) {
      show(ctx.read());
      selectionChanged();
      focusFirst();
    } else reveal(next, { row: 'number' });
  }

  function focusFirst(): void {
    const empty = ctx.read().script.seats.length === 0;
    (empty ? counts : list).querySelector<HTMLElement>('button')?.focus();
  }

  function addPlayers(count: number): void {
    const view = ctx.read();
    const first = freeSeats(view.script)[0];
    const next = addSeats(view.script, view.kind, count);
    const step =
      count === 1 ? playerStep('addPlayer', { seat: first ?? 0 }) : playerStep('addPlayers', { count });
    ctx.commit(scriptEdit(step, view.script, next));
    if (first === undefined) return;
    reveal(first, { row: 'name' });
    // The new player's start waits for a click on the map (UI.md "Empty state", „Dodaj gracza”).
    placing.arm(first);
  }

  /** Who plays `seat` changes as one undo step; the toast says what else the change did. */
  function changeControl(seat: Seat, control: WrittenControl): void {
    const view = ctx.read();
    const entry = view.script.seats.find((row) => row.seat === seat);
    if (entry === undefined) return;
    const change = setControl(view.script, view.kind, seat, control);
    if (change.script === view.script) return;
    ctx.commit(scriptEdit(playerStep('control', { seat }), view.script, change.script));
    if (control === 'closed' && entry.type !== 'none') beforeClosing.set(seat, entry.type);
    const after = ctx.read();
    const player = seatText(own, after, seat, true);
    // What else the change did, each undone with it.
    const alsoDid = [
      ...(change.removedPlan !== null && !isBlankPlan(change.removedPlan)
        ? [formatMessage(own.toasts.planRemoved, { player, computer: lobby.vacantComputer })]
        : []),
      ...demotedWords(change.demoted),
    ];
    if (alsoDid.length > 0) ctx.toast(joinSentences(ctx.words.shell, alsoDid), undo);
    else if (control === 'closed') {
      ctx.toast(formatMessage(own.toasts.closed, { player }));
      // The closed player's detail holds „Otwórz gracza”.
      selected = seat;
      show(after);
    }
    // „AI mapy” is the computer with a plan: choosing it opens the plan (UI.md "Gracze i starty").
    if (control === 'mapAi') ctx.openPlan(seat);
  }

  /** A scenario keeps one person: words naming each player a new person's seat turned over to the
   *  computer, and what it reads as now. */
  function demotedWords(seats: readonly Seat[]): string[] {
    const view = ctx.read();
    return seats.map((seat) => {
      const entry = view.script.seats.find((row) => row.seat === seat);
      const control = entry === undefined ? 'computer' : seatControl(view.script, entry);
      return formatMessage(own.toasts.demoted, {
        player: seatText(own, view, seat, true),
        control: controlName(ctx, control),
      });
    });
  }

  /** „Otwórz gracza”: `seat` takes back the type it had when closed this session, else the computer's,
   *  so its lobby row and plan read as they did. */
  function reopen(seat: Seat): void {
    const view = ctx.read();
    const change = reopenSeat(view.script, view.kind, seat, beforeClosing.get(seat) ?? 'computer');
    if (change.script === view.script) return;
    ctx.commit(scriptEdit(playerStep('control', { seat }), view.script, change.script));
    if (change.demoted.length > 0)
      ctx.toast(joinSentences(ctx.words.shell, demotedWords(change.demoted)), undo);
    else {
      // In place of the toast that said it was closed.
      const after = ctx.read();
      const entry = after.script.seats.find((row) => row.seat === seat);
      const control = entry === undefined ? 'computer' : seatControl(after.script, entry);
      ctx.toast(
        formatMessage(own.toasts.reopened, {
          player: seatText(own, after, seat, true),
          control: controlName(ctx, control),
        }),
      );
    }
  }

  function reveal(seat: Seat, focus: { readonly row: RowControl } | { readonly key: string }): void {
    selected = seat;
    show(ctx.read());
    selectionChanged();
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
    // The armed player's row carries the gold edge while the map waits for its start.
    const edged = placing.armed() ?? selected;
    for (let seat = 0; seat <= last; seat += 1) {
      const entry = seats.find((each) => each.seat === seat);
      if (entry === undefined) {
        order.push(gap(seat));
        continue;
      }
      const row = rows.get(seat) ?? createSeatRow(ctx, seat, events);
      rows.set(seat, row);
      row.show(view, entry, seat === edged);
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
    setHidden(full, free > 0);
    write(countLine, countText(view));
    setHidden(unfilled, view.unfilled === 0);
    const count = view.unfilled;
    write(unfilledText, formatMessage(pluralForm(count, own.unfilled.line, bcp47Tag()), { count }));
    write(unfilledLink, formatMessage(own.unfilled.link, { count }));
    setHidden(roomNote, view.kind !== 'skirmish');
    write(roomNote, own.skirmishTribe);
    const entry = seats.find((each) => each.seat === selected);
    detail.show(
      view,
      entry ?? null,
      entry === undefined ? 'computer' : (beforeClosing.get(entry.seat) ?? 'computer'),
    );
  }

  function gap(seat: Seat): HTMLElement {
    const held = gaps.get(seat) ?? element('li', 'editor-seat editor-seat--gap');
    gaps.set(seat, held);
    write(held, formatMessage(own.row.gap, { seat }));
    return held;
  }

  /** „Bez miejsca startu: …” for the players a person may take without a headquarters, the line that
   *  one without any unit blocks play, and the players in the match beside the closed ones. */
  function countText(view: PlayersView): string {
    const tag = bcp47Tag();
    const persons = view.script.seats.filter((entry) => seatEligibility(view.script, entry).claimable);
    const missing = persons.filter((entry) => !view.starts.has(entry.seat));
    const closed = view.script.seats.filter((entry) => entry.type === 'none').length;
    const parts: string[] = [];
    if (missing.length > 0) {
      parts.push(
        formatMessage(pluralForm(missing.length, own.count.missing, tag), { count: missing.length }),
      );
      // The game starts a player at its first unit, so only a player with none blocks the load.
      if (missing.some((entry) => !view.holdings.has(entry.seat))) parts.push(own.count.unloadable);
    } else if (persons.length > 0) parts.push(own.count.started);
    // A closed person's seat reads closed, so it counts as none.
    if (
      view.kind === 'scenario' &&
      !view.script.seats.some((entry) => seatControl(view.script, entry) === 'human')
    )
      parts.push(formatMessage(own.count.noPerson, { human: lobby.human }));
    if (closed > 0) {
      const playing = view.script.seats.length - closed;
      parts.push(formatMessage(pluralForm(playing, own.count.inGame, tag), { count: playing, closed }));
    }
    parts.push(own.count.numbers);
    return joinSentences(ctx.words.shell, parts);
  }

  return {
    element: root,
    show,
    selected: () => selected,
    reveal,
    focusFirst,
    select: selectSeat,
  };
}
