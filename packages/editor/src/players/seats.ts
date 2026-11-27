import { MAP_PLAYER_COLORS } from '@open-northland/data';
import { type ScriptDocument, SEAT_MAX, type Seat, type SubMapId } from '@open-northland/data/map-format';
import { type IdRefusal, type MapContent, scopeOf } from '../model/index.js';
import { newTextId, recordsSwap, writeRecord } from '../texts/records.js';
import { type MapKind, planOf, seatControl, setControl } from './control.js';
import { type PlayersEdit, playerStep, scriptSwap } from './edit.js';
import { bothWays, DEFAULT_STANCE, rosterSeats, withStances } from './relations.js';

type SeatEntry = ScriptDocument['seats'][number];
export type SeatColour = SeatEntry['colour'];

/** How many seats a map holds: the script numbers 0 to 15, one per sim player. */
export const SEAT_LIMIT = SEAT_MAX + 1;
/** The tribe a new player takes (UI.md „Plemię”). An editor design value. */
export const NEW_SEAT_TRIBE = 'viking';

/** The roster row of `seat`, the first of its rows. */
export function seatEntry(script: ScriptDocument, seat: Seat): SeatEntry | undefined {
  return script.seats.find((entry) => entry.seat === seat);
}

/** The numbers no seat holds, ascending. */
export function freeSeats(script: ScriptDocument): readonly Seat[] {
  const taken = new Set(script.seats.map((entry) => entry.seat));
  return Array.from({ length: SEAT_LIMIT }, (_, seat) => seat).filter((seat) => !taken.has(seat));
}

/** The first lobby colour no seat of `seats` wears; once each is worn, the first that the fewest wear. */
function freeColour(seats: readonly SeatEntry[]): SeatColour {
  const worn = new Map<SeatColour, number>();
  for (const entry of seats) worn.set(entry.colour, (worn.get(entry.colour) ?? 0) + 1);
  let best: SeatColour = MAP_PLAYER_COLORS[0];
  for (const colour of MAP_PLAYER_COLORS) {
    if ((worn.get(colour) ?? 0) < (worn.get(best) ?? 0)) best = colour;
  }
  return best;
}

/**
 * `script` with `count` new players at the lowest free numbers, as many as are free: each in the first
 * lobby colour no other player wears, of tribe {@link NEW_SEAT_TRIBE}, hostile both ways toward every
 * other player. On a skirmish each is the room's choice; on a scenario the first is the person's seat
 * while the map has none, the others the computer's, with the plan the map holds for that number.
 */
export function addSeats(script: ScriptDocument, kind: MapKind, count: number): ScriptDocument {
  const added = freeSeats(script).slice(0, Math.max(0, count));
  if (added.length === 0) return script;
  let seats = [...script.seats];
  for (const seat of added) {
    seats.push({ seat, type: 'computer', tribe: NEW_SEAT_TRIBE, colour: freeColour(seats) });
  }
  seats = seats.sort((a, b) => a.seat - b.seat);
  let next: ScriptDocument = { ...script, seats };
  const others = rosterSeats(next);
  next = withStances(
    next,
    added.flatMap((seat) =>
      others.filter((other) => other !== seat).flatMap((other) => bothWays(seat, other, DEFAULT_STANCE)),
    ),
  );
  const hasPerson = script.seats.some((entry) => seatControl(script, entry) === 'human');
  for (const [at, seat] of added.entries()) {
    // A program the map holds for a number no seat had stays: the new seat plays it.
    const computer = planOf(next, seat) === undefined ? 'computer' : 'mapAi';
    const control = kind === 'skirmish' ? 'room' : at === 0 && !hasPerson ? 'human' : computer;
    next = setControl(next, kind, seat, control).script;
  }
  return next;
}

/** `script` with `seat` in `colour`; a seat that wore it takes the colour `seat` had, so the two swap. */
export function setColour(script: ScriptDocument, seat: Seat, colour: SeatColour): ScriptDocument {
  const entry = seatEntry(script, seat);
  if (entry === undefined || entry.colour === colour) return script;
  const wearer = script.seats.find((other) => other.seat !== seat && other.colour === colour);
  const seats = script.seats.map((row) => {
    if (row.seat === seat) return { ...row, colour };
    return row === wearer ? { ...row, colour: entry.colour } : row;
  });
  return { ...script, seats };
}

/** `script` with `seat` of `tribe`; the seat's map bans written for its former tribe move with it, since
 *  a ban holds for one seat and tribe. */
export function setTribe(script: ScriptDocument, seat: Seat, tribe: string): ScriptDocument {
  const entry = seatEntry(script, seat);
  if (entry === undefined || entry.tribe === tribe) return script;
  const seats = script.seats.map((row) => (row.seat === seat ? { ...row, tribe } : row));
  const permissions = script.start.permissions.map((row) =>
    row.seat === seat && row.tribe === entry.tribe ? { ...row, tribe } : row,
  );
  return { ...script, seats, start: { ...script.start, permissions } };
}

/** `entry` with the flag `key` set, or without it. */
function withFlag(entry: SeatEntry, key: 'neverDies' | 'hideInMenu', on: boolean): SeatEntry {
  const { [key]: _, ...rest } = entry;
  return on ? { ...entry, [key]: true } : rest;
}

/** `script` with `seat` never counted as defeated, or counted again. */
export function setNeverDies(script: ScriptDocument, seat: Seat, on: boolean): ScriptDocument {
  const entry = seatEntry(script, seat);
  if (entry === undefined || (entry.neverDies === true) === on) return script;
  return {
    ...script,
    seats: script.seats.map((row) => (row === entry ? withFlag(row, 'neverDies', on) : row)),
  };
}

/** Whether `seat` is hidden in the player list: on a map with a lobby table by the table alone, which
 *  is what the game reads, else by the seat's own flag. */
export function hiddenInMenu(script: ScriptDocument, seat: Seat): boolean {
  if (script.lobby !== undefined) return script.lobby.hidden.includes(seat);
  return seatEntry(script, seat)?.hideInMenu === true;
}

/** `script` with `seat` hidden in the player list or shown: its own flag, and its place in the lobby
 *  table's hidden seats where the map has the table. */
export function setHiddenInMenu(script: ScriptDocument, seat: Seat, on: boolean): ScriptDocument {
  const entry = seatEntry(script, seat);
  if (entry === undefined) return script;
  const flagged = (entry.hideInMenu === true) === on;
  const seats = flagged
    ? script.seats
    : script.seats.map((row) => (row === entry ? withFlag(row, 'hideInMenu', on) : row));
  const { lobby } = script;
  const listed = lobby === undefined || lobby.hidden.includes(seat) === on;
  if (flagged && listed) return script;
  const hidden = lobby === undefined ? [] : lobby.hidden.filter((each) => each !== seat);
  return {
    ...script,
    seats,
    ...(lobby === undefined || listed
      ? {}
      : { lobby: { ...lobby, hidden: on ? [...hidden, seat].sort((a, b) => a - b) : hidden } }),
  };
}

/** A name edit, refused once a new text found no id left. */
export type NameEdit = PlayersEdit & { readonly refused: IdRefusal | null };

/**
 * The main map or sub-map `subMap` of `map` with `seat` named `typed` in the map's required language,
 * trimmed: its name's text written,
 * or a new text the seat names. An emptied name of a seat without one changes nothing, as does a name
 * that reads so already.
 */
export function setSeatName(map: MapContent, subMap: SubMapId | null, seat: Seat, typed: string): NameEdit {
  const step = playerStep('name', { seat });
  const { script, strings } = scopeOf(map, subMap);
  const language = map.meta.language;
  const entry = seatEntry(script, seat);
  if (entry === undefined) return { step, swaps: [], refused: null };
  if (entry.name !== undefined) {
    const records = writeRecord(strings, entry.name, language, typed);
    return { step, swaps: [recordsSwap(subMap, strings, records)], refused: null };
  }
  if (typed.trim() === '') return { step, swaps: [], refused: null };
  const id = newTextId(strings);
  if (id === null) return { step, swaps: [], refused: 'noFreeId' };
  const named = { ...script, seats: script.seats.map((row) => (row === entry ? { ...row, name: id } : row)) };
  return {
    step,
    swaps: [
      scriptSwap(script, named),
      recordsSwap(subMap, strings, writeRecord(strings, id, language, typed)),
    ],
    refused: null,
  };
}
