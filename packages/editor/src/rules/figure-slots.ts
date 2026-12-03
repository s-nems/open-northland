import type { Figure, PeopleIndex, PersonIdentity } from '@open-northland/data';
import { keptPeople, onSeatPeople, peopleOnSeat, tribeOnSeat } from '@open-northland/data';
import type { LineField } from '@open-northland/map-format';
import { SEAT_FIELD } from './catalogue.js';

/** What reads the people a line names: the people each seat plays, and the content's people. */
export interface LinePeople {
  seatTribe(seat: number): string | undefined;
  readonly people: PeopleIndex;
}

/** The slot of an optional tribe a line stores beside its seat, which shows the seat's own people while
 *  the line names none. */
export interface ShownSlot {
  readonly as: 'ownTribe';
  readonly field: LineField;
}

/** The slot `name` a line of `fields` shows by its seat while it names nothing; undefined for a field
 *  that shows what it holds. */
export function shownSlot(fields: readonly LineField[], name: string): ShownSlot | undefined {
  const own = fields.find((field) => field.name === name && field.value === 'tribe' && field.optional);
  return own === undefined ? undefined : { as: 'ownTribe', field: own };
}

type Stored = Readonly<Record<string, unknown>>;

/** The people of the seat `line` names; undefined while it names none, or one that is no player's. */
export function lineSeatTribe(line: Stored, names: Pick<LinePeople, 'seatTribe'>): string | undefined {
  const seat = line[SEAT_FIELD];
  return typeof seat === 'number' ? names.seatTribe(seat) : undefined;
}

/** What slot `shown` of `line` holds: the tribe it names, else the seat's people; null while it names
 *  neither. */
export function shownValue(
  line: Stored,
  shown: ShownSlot,
  names: Pick<LinePeople, 'seatTribe'>,
): string | null {
  const tribe = line[shown.field.name];
  return peopleOnSeat(typeof tribe === 'string' ? tribe : undefined, lineSeatTribe(line, names)) ?? null;
}

/** The people a line's seat played before its people changed, and the content's people, by which a
 *  figure or a vehicle that names none keeps that people or follows the seat ({@link keptPeople}). */
export interface SeatPeopleChange {
  readonly before: string | undefined;
  readonly people: PeopleIndex;
}

/**
 * `line` of `fields` with its people following its seat: a figure and a vehicle's people that name
 * none are of the seat the line names now, but where `change` keeps the people they were of, and one
 * that names the seat's own leaves it out. The very line where nothing changes.
 */
export function ofOwnSeat(
  line: Stored,
  fields: readonly LineField[],
  names: Pick<LinePeople, 'seatTribe'>,
  change?: SeatPeopleChange,
): Stored {
  const own = lineSeatTribe(line, names);
  const kept = (identity?: PersonIdentity): string | undefined =>
    change === undefined || own === undefined
      ? undefined
      : keptPeople(change.people, change.before, own, identity);
  let next = line;
  for (const field of fields) {
    if (field.value === 'figure') {
      // A line's schema gives a figure field a figure, or null while unfilled.
      const held = (line[field.name] ?? undefined) as Figure | undefined;
      const figure = held === undefined || 'species' in held ? held : onSeatPeople(held, kept(held), own);
      if (figure !== held) next = { ...next, [field.name]: figure };
    } else if (field.value === 'tribe' && field.optional === true) {
      const held = next[field.name];
      const tribe = tribeOnSeat(typeof held === 'string' ? held : undefined, kept(), own);
      if (tribe === held) continue;
      const { [field.name]: _was, ...rest } = next;
      next = tribe === undefined ? rest : { ...rest, [field.name]: tribe };
    }
  }
  return next;
}
