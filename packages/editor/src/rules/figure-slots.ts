import { type Figure, HERO_PROFESSION, type PeopleIndex, type PersonIdentity } from '@open-northland/data';
import { type LineField, onSeatPeople, storedTribe } from '@open-northland/map-format';
import { figureWith, jobOfIdentity, pairOfFigure } from '../objects/played.js';
import { SEAT_FIELD, TRIBE_FIELD } from './catalogue.js';

/** The slot a line shows the trade of its figure or identity in, as the job the content plays it by. */
export const JOB_SLOT = 'job';

/** What reads the people a line names: the people each seat plays, and the content's people. */
export interface LinePeople {
  seatTribe(seat: number): string | undefined;
  readonly people: PeopleIndex;
}

/**
 * A slot a line shows that no field of its own name holds: the people or the job of its figure, the job
 * of its identity, or the people of the vehicle it makes, which the line leaves out while it is the
 * seat's own.
 */
export type ShownSlot =
  | { readonly as: 'figureTribe' | 'figureJob' | 'identityJob'; readonly field: LineField }
  | { readonly as: 'ownTribe'; readonly field: LineField };

/** The slot `name` a line of `fields` shows beside its fields' own; undefined for a field's own slot. */
export function shownSlot(fields: readonly LineField[], name: string): ShownSlot | undefined {
  if (name !== TRIBE_FIELD && name !== JOB_SLOT) return undefined;
  const figure = fields.find((field) => field.value === 'figure');
  if (figure !== undefined) return { as: name === TRIBE_FIELD ? 'figureTribe' : 'figureJob', field: figure };
  if (name === JOB_SLOT) {
    const identity = fields.find((field) => field.value === 'identity');
    return identity === undefined ? undefined : { as: 'identityJob', field: identity };
  }
  const own = fields.find((field) => field.name === name && field.value === 'tribe' && field.optional);
  return own === undefined ? undefined : { as: 'ownTribe', field: own };
}

/** Whether a line shows `field` as slots of other names. */
export const shownInParts = (field: LineField): boolean =>
  field.value === 'figure' || field.value === 'identity';

/** The slots a line of `fields` shows a field of several parts as, in place of the field's own. */
export function partSlots(fields: readonly LineField[]): readonly string[] {
  if (fields.some((field) => field.value === 'figure')) return [TRIBE_FIELD, JOB_SLOT];
  return fields.some((field) => field.value === 'identity') ? [JOB_SLOT] : [];
}

type Stored = Readonly<Record<string, unknown>>;

/** The people of the seat `line` names; undefined while it names none, or one that is no player's. */
function ownTribe(line: Stored, names: Pick<LinePeople, 'seatTribe'>): string | undefined {
  const seat = line[SEAT_FIELD];
  return typeof seat === 'number' ? names.seatTribe(seat) : undefined;
}

// A line's schema gives a field of either value this shape, or null while unfilled.
const figureIn = (line: Stored, field: LineField): Figure | undefined =>
  (line[field.name] ?? undefined) as Figure | undefined;
const identityIn = (line: Stored, field: LineField): PersonIdentity | undefined =>
  (line[field.name] ?? undefined) as PersonIdentity | undefined;

/** What slot `shown` of `line` holds: a tribe or a job by its slug, the seat's people where the line
 *  names none, a profession or a species the content has no job for by its own name; null while
 *  unfilled. */
export function shownValue(line: Stored, shown: ShownSlot, names: LinePeople): string | null {
  const own = ownTribe(line, names);
  switch (shown.as) {
    case 'ownTribe': {
      const tribe = line[shown.field.name];
      return typeof tribe === 'string' ? tribe : (own ?? null);
    }
    case 'identityJob': {
      const identity = identityIn(line, shown.field);
      if (identity === undefined) return null;
      return jobOfIdentity(identity, names.people) ?? identity.profession;
    }
    case 'figureTribe': {
      const figure = figureIn(line, shown.field);
      if (figure === undefined) return own ?? null;
      const named = 'species' in figure ? undefined : figure.tribe;
      return pairOfFigure(figure, own, names.people)?.tribe ?? named ?? own ?? null;
    }
    case 'figureJob': {
      const figure = figureIn(line, shown.field);
      if (figure === undefined) return null;
      const named = 'species' in figure ? figure.species : figure.profession;
      return pairOfFigure(figure, own, names.people)?.job ?? named;
    }
  }
}

/** `identity` as a line writes it: only the parts it holds. */
function written(identity: PersonIdentity): PersonIdentity {
  const { profession, hero, stage, sex, weapon } = identity;
  return {
    profession,
    ...(hero === undefined ? {} : { hero }),
    ...(stage === undefined ? {} : { stage }),
    ...(sex === undefined ? {} : { sex }),
    ...(weapon === undefined ? {} : { weapon }),
  };
}

/** `figure` after a pick of `tribe`, null leaving its people out, and of `job`; undefined where the
 *  pick changes nothing. */
function pickedFigure(
  figure: Figure | undefined,
  tribe: unknown,
  job: unknown,
  own: string | undefined,
  people: PeopleIndex,
): Figure | undefined {
  const trade = typeof job === 'string' ? job : undefined;
  if (typeof tribe === 'string') {
    // A line without its person yet takes none for a people it is of already.
    if (figure === undefined && trade === undefined && tribe === own) return undefined;
    return figureWith(figure, { tribe, job: trade }, own, people);
  }
  const unnamed = tribe === null ? withoutTribe(figure) : figure;
  if (trade === undefined) return unnamed === figure ? undefined : unnamed;
  return figureWith(unnamed, { job: trade }, own, people);
}

/** `figure` naming no people, which a hero and a monster cannot be. */
function withoutTribe(figure: Figure | undefined): Figure | undefined {
  if (figure === undefined || 'species' in figure || figure.tribe === undefined) return figure;
  if (figure.profession === HERO_PROFESSION) return figure;
  const { tribe: _named, ...rest } = figure;
  return rest;
}

/**
 * `line` of `fields` with its people following its seat: a figure and a vehicle's people that name
 * none are of the seat the line names now, and one that names the seat's own leaves it out. The very
 * line where nothing changes.
 */
export function ofOwnSeat(
  line: Stored,
  fields: readonly LineField[],
  names: Pick<LinePeople, 'seatTribe'>,
): Stored {
  const own = ownTribe(line, names);
  let next = line;
  for (const field of fields) {
    if (field.value === 'figure') {
      const held = figureIn(line, field);
      const figure = held === undefined ? undefined : onSeatPeople(held, undefined, own);
      if (figure !== held) next = { ...next, [field.name]: figure };
    } else if (field.value === 'tribe' && field.optional === true) {
      const tribe = next[field.name];
      if (tribe === null || (typeof tribe === 'string' && storedTribe(tribe, own) === undefined)) {
        const { [field.name]: _own, ...rest } = next;
        next = rest;
      }
    }
  }
  return next;
}

/**
 * `line` of `fields`, already holding the picks of its own fields, with the picks `values` of the slots
 * it shows beside them written into what holds them, and with its people following its seat
 * ({@link ofOwnSeat}). A pick that names nobody changes nothing.
 */
export function withShownSlots(
  line: Stored,
  fields: readonly LineField[],
  values: Stored,
  names: LinePeople,
): Stored {
  const own = ownTribe(line, names);
  let next = line;
  for (const field of fields) {
    if (field.value === 'figure' && (TRIBE_FIELD in values || JOB_SLOT in values)) {
      const held = figureIn(line, field);
      const picked = pickedFigure(held, values[TRIBE_FIELD], values[JOB_SLOT], own, names.people);
      if (picked !== undefined) next = { ...next, [field.name]: picked };
    } else if (field.value === 'identity' && typeof values[JOB_SLOT] === 'string') {
      const identity = names.people.identityOf(values[JOB_SLOT]);
      if (identity !== undefined) next = { ...next, [field.name]: written(identity) };
    }
  }
  return ofOwnSeat(next, fields, names);
}
