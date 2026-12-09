import {
  keptPeople,
  onSeatPeople,
  type PeopleIndex,
  PLAYER_COLOR_NAMES,
  SEAT_MAX,
  type Seat,
  type SubMapId,
  tribeOnSeat,
  withStoredTribe,
} from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type ScriptDocument,
} from '@open-northland/map-format';
import { type IdRefusal, type MapContent, scopeOf } from '../model/index.js';
import { identityOf } from '../objects/played.js';
import { SEAT_FIELD } from '../rules/catalogue.js';
import { ofOwnSeat } from '../rules/figure-slots.js';
import { newTextId, recordsSwap, writeRecord } from '../texts/records.js';
import { type MapKind, planOf, seatControl, setControl } from './control.js';
import { type PlayersEdit, playerStep, scriptSwap } from './edit.js';
import { bothWays, DEFAULT_STANCE, rosterSeats, withStances } from './relations.js';
import { distinctBans } from './start.js';

type SeatEntry = ScriptDocument['seats'][number];
type SeatColor = SeatEntry['color'];

/** How many seats a map holds: the script numbers 0 to 19, one per sim player. */
export const SEAT_LIMIT = SEAT_MAX + 1;
/** The tribe a new player takes. An editor design value. */
const NEW_SEAT_TRIBE = 'viking';

/** The roster row of `seat`, the first of its rows. */
function seatEntry(script: ScriptDocument, seat: Seat): SeatEntry | undefined {
  return script.seats.find((entry) => entry.seat === seat);
}

/** The numbers no seat holds, ascending. */
export function freeSeats(script: ScriptDocument): readonly Seat[] {
  const taken = new Set(script.seats.map((entry) => entry.seat));
  return Array.from({ length: SEAT_LIMIT }, (_, seat) => seat).filter((seat) => !taken.has(seat));
}

/** The first lobby color no seat of `seats` wears, in id order so the original's ten come first. The
 *  game has more colors than a map has seats, so one is always free. */
function freeColor(seats: readonly SeatEntry[]): SeatColor {
  const worn = new Set(seats.map((entry) => entry.color));
  return PLAYER_COLOR_NAMES.find((color) => !worn.has(color)) ?? PLAYER_COLOR_NAMES[0];
}

/**
 * `script` with `count` new players at the lowest free numbers, as many as are free: each in the first
 * lobby color no other player wears, of tribe {@link NEW_SEAT_TRIBE}, hostile both ways toward every
 * other player. On a skirmish each is the room's choice; on a scenario the first is the person's seat
 * while the map has none, the others the computer's, with the plan the map holds for that number.
 */
export function addSeats(script: ScriptDocument, kind: MapKind, count: number): ScriptDocument {
  const added = freeSeats(script).slice(0, Math.max(0, count));
  if (added.length === 0) return script;
  let seats = [...script.seats];
  for (const seat of added) {
    seats.push({ seat, control: 'computer', tribe: NEW_SEAT_TRIBE, color: freeColor(seats) });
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

/** `script` with `seat` in `color`, the other seats untouched: several seats may wear one color, as the
 *  computer players of one faction on the shipped maps do. */
export function setColor(script: ScriptDocument, seat: Seat, color: SeatColor): ScriptDocument {
  const entry = seatEntry(script, seat);
  if (entry === undefined || entry.color === color) return script;
  const seats = script.seats.map((row) => (row.seat === seat ? { ...row, color } : row));
  return { ...script, seats };
}

/**
 * `script` with `seat` of `tribe`. What is the seat's and names no people, its people and vehicles, its
 * map bans, the people its rule lines and its plan make, follows it where `tribe` has it and else names
 * the people it was of ({@link keptPeople}, the rule of a seat's change of people). What named `tribe`
 * beside the seat leaves it out, since nothing names its seat's own people but a hero.
 */
export function setTribe(
  script: ScriptDocument,
  seat: Seat,
  tribe: string,
  people: PeopleIndex,
): ScriptDocument {
  const entry = seatEntry(script, seat);
  if (entry === undefined || entry.tribe === tribe) return script;
  const before = entry.tribe;
  const seats = script.seats.map((row) => (row.seat === seat ? { ...row, tribe } : row));
  const own = (of: Seat): string | undefined => seats.find((row) => row.seat === of)?.tribe;
  const units = script.units.map((unit) => {
    if (unit.seat !== seat || (unit.kind !== 'person' && unit.kind !== 'vehicle')) return unit;
    const identity = unit.kind === 'person' ? identityOf(unit) : undefined;
    return onSeatPeople(unit, keptPeople(people, before, tribe, identity), tribe);
  });
  const bans = distinctBans(
    script.start.bans.map((row) =>
      row.seat === seat
        ? withStoredTribe(row, tribeOnSeat(row.tribe, keptPeople(people, before, tribe), tribe))
        : row,
    ),
    own,
  );
  const names = { seatTribe: own };
  const change = { before, people };
  const ofSeat = <Line extends ConditionLine | ActionLine>(line: Line, fields: readonly LineField[]): Line =>
    // Only the people a line of the seat names change, so it stays a line of its kind.
    Reflect.get(line, SEAT_FIELD) === seat ? (ofOwnSeat(line, fields, names, change) as Line) : line;
  const folders = script.folders.map((folder) => ({
    ...folder,
    rules: folder.rules.map((rule) => ({
      ...rule,
      conditions: rule.conditions.map((line) => ofSeat(line, GOAL_FIELDS[line.kind])),
      actions: rule.actions.map((line) => ofSeat(line, RESULT_FIELDS[line.kind])),
    })),
  }));
  const computer = script.computer.map((plan) =>
    plan.seat !== seat
      ? plan
      : {
          ...plan,
          tasks: plan.tasks.map((task) =>
            task.kind === 'spawnPeople'
              ? {
                  ...task,
                  figure:
                    'species' in task.figure
                      ? task.figure
                      : onSeatPeople(task.figure, keptPeople(people, before, tribe, task.figure), tribe),
                }
              : task,
          ),
        },
  );
  return { ...script, seats, units, folders, computer, start: { ...script.start, bans } };
}

/** `entry` with the flag `key` set, or without it. */
function withFlag(entry: SeatEntry, key: 'neverDies', on: boolean): SeatEntry {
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

/** Whether `seat` is hidden in the player list: one of the lobby table's hidden seats. */
export function hiddenInMenu(script: ScriptDocument, seat: Seat): boolean {
  return script.lobby?.hidden?.includes(seat) ?? false;
}

/** `script` with `seat` among the lobby table's hidden seats, or out of them; none hidden is the
 *  absent list. A map without the table lists no players to hide one from, so it stays as it is. */
export function setHiddenInMenu(script: ScriptDocument, seat: Seat, on: boolean): ScriptDocument {
  const { lobby } = script;
  if (seatEntry(script, seat) === undefined || lobby === undefined || hiddenInMenu(script, seat) === on)
    return script;
  const { hidden = [], ...rest } = lobby;
  const others = hidden.filter((each) => each !== seat);
  const next = on ? [...others, seat].sort((a, b) => a - b) : others;
  return { ...script, lobby: next.length === 0 ? rest : { ...lobby, hidden: next } };
}

/** A name edit, refused once a new text found no id left. */
type NameEdit = PlayersEdit & { readonly refused: IdRefusal | null };

/**
 * The main map or sub-map `subMap` of `map` with `seat` named `typed` in the map's required language,
 * trimmed: its name's text written,
 * or a new text the seat names. An emptied name of a seat without one changes nothing, as does a name
 * that reads so already.
 */
export function setSeatName(map: MapContent, subMap: SubMapId | null, seat: Seat, typed: string): NameEdit {
  const step = playerStep('name', { seat });
  const { script, texts } = scopeOf(map, subMap);
  const language = map.meta.language;
  const entry = seatEntry(script, seat);
  if (entry === undefined) return { step, swaps: [], refused: null };
  if (entry.name !== undefined) {
    const records = writeRecord(texts, entry.name, language, typed);
    return { step, swaps: [recordsSwap(subMap, texts, records)], refused: null };
  }
  if (typed.trim() === '') return { step, swaps: [], refused: null };
  const id = newTextId(texts);
  if (id === null) return { step, swaps: [], refused: 'noFreeId' };
  const named = { ...script, seats: script.seats.map((row) => (row === entry ? { ...row, name: id } : row)) };
  return {
    step,
    swaps: [scriptSwap(script, named), recordsSwap(subMap, texts, writeRecord(texts, id, language, typed))],
    refused: null,
  };
}
