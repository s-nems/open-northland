import { mapSlotEligibility, type Seat } from '@open-northland/data';
import {
  type ComputerSeat,
  listedForMultiplayer,
  type MetaDocument,
  type ScriptDocument,
  SEAT_PLAYER_TYPES,
} from '@open-northland/map-format';
import type { EditorDocument } from '../model/index.js';

type SeatEntry = ScriptDocument['seats'][number];
type Lobby = NonNullable<ScriptDocument['lobby']>;
type LobbyControl = Lobby['offers'][number]['allowed'][number];
export type MapKind = EditorDocument['kind'];

/**
 * Who plays a seat, as the Players stage names it: a person (`human`), the
 * engine's computer player (`computer`), that player with the map's plan (`mapAi`), the room's choice
 * (`room`), nobody (`closed`), or, on a converted map, a seat no person may take and the computer may
 * not play (`idle`), which the editor reads and never writes.
 */
export type SeatControl = WrittenControl | 'idle';
/** The controls the editor writes. */
export type WrittenControl = 'human' | 'computer' | 'mapAi' | 'room' | 'closed';
/** The type a closed seat is given back. */
export type ReopenedType = 'human' | 'computer';

/** The controls each kind of map offers, in the select's order. */
export const OFFERED_CONTROLS: Readonly<Record<MapKind, readonly WrittenControl[]>> = {
  skirmish: ['room', 'computer', 'mapAi', 'closed'],
  scenario: ['human', 'computer', 'mapAi', 'closed'],
};

/** The kind whose seats a scope writes: a sub-map is one player's world with no lobby, a scenario's
 *  whatever the map's kind. */
export function scopeKind(kind: MapKind, subMap: string | null): MapKind {
  return subMap === null ? kind : 'scenario';
}

/** Whether the scope plays as a multiplayer map: the main script of a map its meta lists for
 *  multiplayer, the one place that decides it. */
export function playsAsMultiplayer(meta: Pick<MetaDocument, 'listing'>, subMap: string | null): boolean {
  return subMap === null && listedForMultiplayer(meta.listing.types);
}

/** The lobby row a room's choice writes: a person, the computer or nobody. */
const ROOM_OFFERS: readonly LobbyControl[] = ['human', 'computer', 'none'];
/** The lobby row the computer of a skirmish writes. */
const COMPUTER_OFFERS: readonly LobbyControl[] = ['computer'];
/** The order the format keeps a lobby row's controls in. */
const CONTROL_ORDER: readonly LobbyControl[] = ['human', 'computer', 'none'];
/** A lobby table without rows, which a skirmish's first lobby setting writes. */
export const EMPTY_LOBBY: Lobby = { offers: [] };

/** The first lobby row of `seat`, the one the game reads. */
function lobbyRow(script: ScriptDocument, seat: Seat): Lobby['offers'][number] | undefined {
  return script.lobby?.offers.find((offer) => offer.seat === seat);
}

/** The plan of `seat`, the first of its rows. */
export function planOf(script: ScriptDocument, seat: Seat): ComputerSeat | undefined {
  return script.computer.find((row) => row.seat === seat);
}

/** What the lobby lets a person and the machine do with a seat (MAP-FORMAT.md "Seats and the lobby"). */
export function seatEligibility(script: ScriptDocument, entry: SeatEntry) {
  const row = lobbyRow(script, entry.seat);
  return mapSlotEligibility(
    SEAT_PLAYER_TYPES[entry.control],
    row === undefined
      ? undefined
      : {
          allowed: row.allowed.map((control) => SEAT_PLAYER_TYPES[control]),
          ...(row.noIdle === true ? { noIdle: row.noIdle } : {}),
        },
  );
}

/**
 * The control a seat reads as, by the first row of MAP-FORMAT.md's order that it matches: closed; idle (no
 * person may take it and the machine is not allowed, so the lobby leaves it idle); reserved for the
 * computer, with a plan or without one; a person's seat with no lobby row or a row that offers only a
 * person; any other seat a person may take.
 */
export function seatControl(script: ScriptDocument, entry: SeatEntry): SeatControl {
  if (entry.control === 'none') return 'closed';
  const { claimable, aiAllowed } = seatEligibility(script, entry);
  if (!claimable && !aiAllowed) return 'idle';
  if (!claimable) return planOf(script, entry.seat) === undefined ? 'computer' : 'mapAi';
  const row = lobbyRow(script, entry.seat);
  const personOnly = row === undefined || (row.allowed.length === 1 && row.allowed[0] === 'human');
  return claimable && personOnly ? 'human' : 'room';
}

/** The control the Players stage shows: on a skirmish a person's seat is the room's choice too, its
 *  {@link RoomOffers} saying what the room may do with it when nobody takes it. */
export function shownControl(script: ScriptDocument, kind: MapKind, entry: SeatEntry): SeatControl {
  const control = seatControl(script, entry);
  return kind === 'skirmish' && control === 'human' ? 'room' : control;
}

/** What the lobby may do with a seat a person may take that nobody takes: hand it to the computer, leave
 *  it out of the match with everything it owns, or leave it idle. Without `computer` the seat only does
 *  not start with it: the lobby still offers it. Idle stays allowed while neither of the others is. */
export interface RoomOffers {
  readonly computer: boolean;
  readonly empty: boolean;
  readonly idle: boolean;
}

/** The {@link RoomOffers} of a seat a person may take; null for any other seat, whose lobby mode the
 *  map fixes. */
export function roomOffers(script: ScriptDocument, entry: SeatEntry): RoomOffers | null {
  const { claimable, aiAllowed, noneAllowed, idleAllowed } = seatEligibility(script, entry);
  return claimable ? { computer: aiAllowed, empty: noneAllowed, idle: idleAllowed } : null;
}

/** `script` with the lobby row of `seat`, a seat a person may take, offering a person and `offers`, idle
 *  kept while it offers nothing else; the same script for any other seat or offers it already has. */
export function setRoomOffers(script: ScriptDocument, seat: Seat, offers: RoomOffers): ScriptDocument {
  const entry = script.seats.find((row) => row.seat === seat);
  const held = entry === undefined ? null : roomOffers(script, entry);
  const noIdle = !offers.idle && (offers.computer || offers.empty);
  const same =
    held !== null && held.computer === offers.computer && held.empty === offers.empty && held.idle !== noIdle;
  if (held === null || same) return script;
  const allowed: LobbyControl[] = ['human'];
  if (offers.computer) allowed.push('computer');
  if (offers.empty) allowed.push('none');
  return withLobbyRow(script, seat, allowed, noIdle);
}

/** A blank plan: the computer runs every module and the plan holds no line. */
export function blankPlan(seat: Seat): ComputerSeat {
  return { seat, conditions: [], tasks: [] };
}

/** Whether `plan` holds nothing a blank one lacks: no switch, limit, place or line. */
export function isBlankPlan(plan: ComputerSeat): boolean {
  const blank = blankPlan(plan.seat);
  const fields = new Set([...Object.keys(plan), ...Object.keys(blank)]);
  return [...fields].every(
    (field) => JSON.stringify(Reflect.get(plan, field)) === JSON.stringify(Reflect.get(blank, field)),
  );
}

/** `script` with the seat's lobby row `allowed`, barring idle with `noIdle`, or without any row of it for
 *  undefined; a missing table is made for a row. */
function withLobbyRow(
  script: ScriptDocument,
  seat: Seat,
  allowed: readonly LobbyControl[] | undefined,
  noIdle = false,
): ScriptDocument {
  const lobby = script.lobby;
  const held = lobby?.offers.filter((offer) => offer.seat === seat) ?? [];
  const first = held[0];
  const same =
    allowed === undefined
      ? held.length === 0
      : held.length === 1 &&
        first !== undefined &&
        sameControls(first.allowed, sortedControls(allowed)) &&
        (first.noIdle === true) === noIdle;
  if (same) return script;
  if (lobby === undefined && allowed === undefined) return script;
  const others = (lobby?.offers ?? []).filter((offer) => offer.seat !== seat);
  const row =
    allowed === undefined
      ? []
      : [{ seat, allowed: sortedControls(allowed), ...(noIdle ? { noIdle: true as const } : {}) }];
  const offers = [...others, ...row].sort((a, b) => a.seat - b.seat);
  return { ...script, lobby: { ...(lobby ?? EMPTY_LOBBY), offers } };
}

const sameControls = (a: readonly LobbyControl[], b: readonly LobbyControl[]): boolean =>
  a.length === b.length && a.every((control, at) => control === b[at]);
const sortedControls = (controls: readonly LobbyControl[]): LobbyControl[] =>
  [...controls].sort((a, b) => CONTROL_ORDER.indexOf(a) - CONTROL_ORDER.indexOf(b));

/** `script` with the seat's plan `plan`, or without one for undefined. */
export function withPlan(script: ScriptDocument, seat: Seat, plan: ComputerSeat | undefined): ScriptDocument {
  const held = planOf(script, seat);
  if (held === plan) return script;
  const others = script.computer.filter((row) => row.seat !== seat);
  const computer = plan === undefined ? others : [...others, plan].sort((a, b) => a.seat - b.seat);
  return { ...script, computer };
}

function withType(script: ScriptDocument, seat: Seat, control: SeatEntry['control']): ScriptDocument {
  if (script.seats.every((entry) => entry.seat !== seat || entry.control === control)) return script;
  return {
    ...script,
    seats: script.seats.map((entry) => (entry.seat === seat ? { ...entry, control } : entry)),
  };
}

/** `next` with every seat but `seat` that reads as a person's in `before` turned over to the computer,
 *  each keeping its plan, and those seats. */
function demoteOtherPersons(
  before: ScriptDocument,
  next: ScriptDocument,
  seat: Seat,
): { readonly script: ScriptDocument; readonly demoted: readonly Seat[] } {
  let script = next;
  const demoted: Seat[] = [];
  for (const other of before.seats) {
    if (other.seat === seat || seatControl(before, other) !== 'human') continue;
    demoted.push(other.seat);
    script = withLobbyRow(withType(script, other.seat, 'computer'), other.seat, undefined);
  }
  return { script, demoted };
}

/** A change of a seat's control: the script it leaves, the plan it took away, and the seats a scenario's
 *  new person's seat turned over to the computer. */
interface ControlChange {
  readonly script: ScriptDocument;
  readonly removedPlan: ComputerSeat | null;
  readonly demoted: readonly Seat[];
}

/**
 * `script` with `seat` played as `control`, written as MAP-FORMAT.md's "Written as" table says for a map of
 * `kind`. „Człowiek” and a scenario's „Komputer” leave the seat no lobby row; a skirmish's computer and
 * the room's choice write one. „Komputer” takes
 * the seat's plan away; „AI mapy” keeps the plan it holds or writes a blank one. „Zamknięte” changes
 * the type alone, so the lobby row and the plan come back with the control. „Człowiek” on a scenario
 * turns every other seat that reads as a person's over to the computer, keeping its plan. The same
 * script when the seat already reads as `control`, or the roster lacks it. A scenario's scope reads no
 * lobby table, so a change there also drops one an earlier build left (`fit.lobbyOffMultiplayer`).
 */
export function setControl(
  script: ScriptDocument,
  kind: MapKind,
  seat: Seat,
  control: WrittenControl,
): ControlChange {
  const change = controlChange(script, kind, seat, control);
  if (kind === 'skirmish' || change.script === script || change.script.lobby === undefined) return change;
  const { lobby: _stray, ...unlobbied } = change.script;
  return { ...change, script: unlobbied };
}

function controlChange(
  script: ScriptDocument,
  kind: MapKind,
  seat: Seat,
  control: WrittenControl,
): ControlChange {
  const entry = script.seats.find((row) => row.seat === seat);
  const unchanged: ControlChange = { script, removedPlan: null, demoted: [] };
  if (entry === undefined || seatControl(script, entry) === control) return unchanged;
  const plan = planOf(script, seat);
  const computerRow = kind === 'skirmish' ? COMPUTER_OFFERS : undefined;
  switch (control) {
    case 'closed':
      return { ...unchanged, script: withType(script, seat, 'none') };
    case 'room':
      return { ...unchanged, script: withLobbyRow(withType(script, seat, 'computer'), seat, ROOM_OFFERS) };
    case 'computer': {
      const next = withPlan(
        withLobbyRow(withType(script, seat, 'computer'), seat, computerRow),
        seat,
        undefined,
      );
      return { script: next, removedPlan: plan ?? null, demoted: [] };
    }
    case 'mapAi': {
      const next = withLobbyRow(withType(script, seat, 'computer'), seat, computerRow);
      return { ...unchanged, script: withPlan(next, seat, plan ?? blankPlan(seat)) };
    }
    case 'human': {
      const next = withLobbyRow(withType(script, seat, 'human'), seat, undefined);
      if (kind === 'skirmish') return { ...unchanged, script: next };
      return { ...demoteOtherPersons(script, next, seat), removedPlan: null };
    }
  }
}

/**
 * `script` with closed `seat` played again as `type`: the type alone changes, so the lobby row and the
 * plan it kept while closed decide its control as they did. A seat that reads
 * as a person once given back, whatever its type, turns a scenario's other person over to the computer,
 * as „Człowiek” does. The same script for a seat that is not closed.
 */
export function reopenSeat(
  script: ScriptDocument,
  kind: MapKind,
  seat: Seat,
  type: ReopenedType,
): ControlChange {
  const entry = script.seats.find((row) => row.seat === seat);
  const unchanged: ControlChange = { script, removedPlan: null, demoted: [] };
  if (entry?.control !== 'none') return unchanged;
  const next = withType(script, seat, type);
  const reopened = next.seats.find((row) => row.seat === seat);
  if (kind === 'skirmish' || reopened === undefined || seatControl(next, reopened) !== 'human')
    return { ...unchanged, script: next };
  return { ...demoteOtherPersons(script, next, seat), removedPlan: null };
}

/** The control closed `seat` reads as once {@link reopenSeat} gives it back `type`. */
export function reopenedControl(script: ScriptDocument, seat: Seat, type: ReopenedType): SeatControl {
  const reopened = withType(script, seat, type);
  const entry = reopened.seats.find((row) => row.seat === seat);
  return entry === undefined ? 'closed' : seatControl(reopened, entry);
}
