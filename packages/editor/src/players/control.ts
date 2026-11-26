import { mapSlotEligibility } from '@open-northland/data';
import type { ComputerSeat, MetaDocument, ScriptDocument, Seat } from '@open-northland/data/map-format';

type SeatEntry = ScriptDocument['seats'][number];
type Lobby = NonNullable<ScriptDocument['lobby']>;
type LobbyControl = Lobby['offers'][number]['allowed'][number];
export type MapKind = MetaDocument['kind'];

/**
 * Who plays a seat, as the Players stage names it (UI.md "Gracze i starty"): a person (`human`), the
 * engine's computer player (`computer`), that player with the map's plan (`mapAi`), the room's choice
 * (`room`), or nobody (`closed`).
 */
export type SeatControl = 'human' | 'computer' | 'mapAi' | 'room' | 'closed';

/** The controls each kind of map offers, in the select's order. */
export const OFFERED_CONTROLS: Readonly<Record<MapKind, readonly SeatControl[]>> = {
  skirmish: ['room', 'computer', 'mapAi', 'closed'],
  scenario: ['human', 'computer', 'mapAi', 'closed'],
};

/** The lobby row a room's choice writes: a person, the computer or nobody. */
const ROOM_OFFERS: readonly LobbyControl[] = ['human', 'computer', 'none'];
/** The lobby row the computer of a skirmish writes. */
const COMPUTER_OFFERS: readonly LobbyControl[] = ['computer'];
/** The order the format keeps a lobby row's controls in. */
const CONTROL_ORDER: readonly LobbyControl[] = ['human', 'computer', 'none'];
/** A lobby table without rows, which a skirmish's first lobby setting writes. */
export const EMPTY_LOBBY: Lobby = { offers: [], hidden: [], fixedColours: false, unparsed: [] };
/** The lobby's word for a seat's type: the game calls the computer `ai`. */
const LOBBY_TYPE = { human: 'human', computer: 'ai', none: 'none' } as const;

/** The first lobby row of `seat`, the one the game reads. */
export function lobbyRow(script: ScriptDocument, seat: Seat): Lobby['offers'][number] | undefined {
  return script.lobby?.offers.find((offer) => offer.seat === seat);
}

/** The plan of `seat`, the first of its rows. */
export function planOf(script: ScriptDocument, seat: Seat): ComputerSeat | undefined {
  return script.computer.find((row) => row.seat === seat);
}

/** What the lobby lets a person and the machine do with a seat (FORMAT.md "Seats and the lobby"). */
export function seatEligibility(script: ScriptDocument, entry: SeatEntry) {
  const allowed = lobbyRow(script, entry.seat)?.allowed.map((control) => LOBBY_TYPE[control]);
  return mapSlotEligibility(LOBBY_TYPE[entry.type], allowed);
}

/**
 * The control a seat reads as, by the first row of FORMAT.md's order that it matches: closed; reserved
 * for the computer, with a plan or without one; a person's seat with no lobby row or a row that offers
 * only a person; any other seat a person may take. A seat that is none of these (not closed, no person
 * may take it, the machine not allowed) is left to its lobby row, as the room's choice.
 */
export function seatControl(script: ScriptDocument, entry: SeatEntry): SeatControl {
  if (entry.type === 'none') return 'closed';
  const { claimable, aiAllowed } = seatEligibility(script, entry);
  if (!claimable && aiAllowed) return planOf(script, entry.seat) === undefined ? 'computer' : 'mapAi';
  const row = lobbyRow(script, entry.seat);
  const personOnly = row === undefined || (row.allowed.length === 1 && row.allowed[0] === 'human');
  return claimable && personOnly ? 'human' : 'room';
}

/** A blank plan: the computer runs every module and the plan holds no line. */
export function blankPlan(seat: Seat): ComputerSeat {
  return {
    seat,
    allDisabled: false,
    computerDisabled: false,
    disabledModules: [],
    conditions: [],
    tasks: [],
    unparsed: [],
  };
}

/** `script` with the seat's lobby row `allowed`, or without any row of it for undefined; a missing
 *  table is made for a row. */
function withLobbyRow(
  script: ScriptDocument,
  seat: Seat,
  allowed: readonly LobbyControl[] | undefined,
): ScriptDocument {
  const lobby = script.lobby;
  const held = lobby?.offers.filter((offer) => offer.seat === seat) ?? [];
  const same =
    allowed === undefined
      ? held.length === 0
      : held.length === 1 && sameControls(held[0]?.allowed ?? [], allowed);
  if (same) return script;
  if (lobby === undefined && allowed === undefined) return script;
  const others = (lobby?.offers ?? []).filter((offer) => offer.seat !== seat);
  const row = allowed === undefined ? [] : [{ seat, allowed: sortedControls(allowed) }];
  const offers = [...others, ...row].sort((a, b) => a.seat - b.seat);
  return { ...script, lobby: { ...(lobby ?? EMPTY_LOBBY), offers } };
}

const sameControls = (a: readonly LobbyControl[], b: readonly LobbyControl[]): boolean =>
  a.length === b.length && a.every((control, at) => control === b[at]);
const sortedControls = (controls: readonly LobbyControl[]): LobbyControl[] =>
  [...controls].sort((a, b) => CONTROL_ORDER.indexOf(a) - CONTROL_ORDER.indexOf(b));

/** `script` with the seat's plan `plan`, or without one for undefined. */
function withPlan(script: ScriptDocument, seat: Seat, plan: ComputerSeat | undefined): ScriptDocument {
  const held = planOf(script, seat);
  if (held === plan) return script;
  const others = script.computer.filter((row) => row.seat !== seat);
  const computer = plan === undefined ? others : [...others, plan].sort((a, b) => a.seat - b.seat);
  return { ...script, computer };
}

function withType(script: ScriptDocument, seat: Seat, type: SeatEntry['type']): ScriptDocument {
  if (script.seats.every((entry) => entry.seat !== seat || entry.type === type)) return script;
  return {
    ...script,
    seats: script.seats.map((entry) => (entry.seat === seat ? { ...entry, type } : entry)),
  };
}

/** A change of a seat's control: the script it leaves, the plan it took away, and the seats a scenario's
 *  new person's seat turned over to the computer. */
export interface ControlChange {
  readonly script: ScriptDocument;
  readonly removedPlan: ComputerSeat | null;
  readonly demoted: readonly Seat[];
}

/**
 * `script` with `seat` played as `control`, written as FORMAT.md's "Written as" table says for a map of
 * `kind`. „Człowiek” and a scenario's „Komputer” leave the seat no lobby row; a skirmish's computer and
 * the room's choice write one. „Komputer” takes
 * the seat's plan away; „AI mapy” keeps the plan it holds or writes a blank one. „Zamknięte” changes
 * the type alone, so the lobby row and the plan come back with the control. „Człowiek” on a scenario
 * turns every other seat that reads as a person's over to the computer, keeping its plan. The same
 * script when the seat already reads as `control`, or the roster lacks it.
 */
export function setControl(
  script: ScriptDocument,
  kind: MapKind,
  seat: Seat,
  control: SeatControl,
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
      let next = withLobbyRow(withType(script, seat, 'human'), seat, undefined);
      const demoted: Seat[] = [];
      if (kind === 'scenario') {
        for (const other of script.seats) {
          if (other.seat === seat || seatControl(script, other) !== 'human') continue;
          demoted.push(other.seat);
          next = withLobbyRow(withType(next, other.seat, 'computer'), other.seat, undefined);
        }
      }
      return { script: next, removedPlan: null, demoted };
    }
  }
}

/** The control „Otwórz gracza” gives a closed seat back when the session does not remember its own
 *  (UI.md "Zamknięty gracz"): „AI mapy” with a plan, the room's choice with a lobby row that offers a
 *  person, otherwise „Komputer”. */
export function reopenedControl(script: ScriptDocument, seat: Seat): SeatControl {
  if (planOf(script, seat) !== undefined) return 'mapAi';
  return lobbyRow(script, seat)?.allowed.includes('human') === true ? 'room' : 'computer';
}
