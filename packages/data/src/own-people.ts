import { HERO_PROFESSION } from './catalog/person-identities.js';
import type { PeopleIndex, PersonIdentity } from './people-table.js';

/**
 * The people of a thing a seat owns or names: a person, a figure, a vehicle or a ban. Its `tribe`,
 * absent, is the seat's own people by the seat's `seats` row, and present it names another: a seat's own
 * tribe is never written, but by a hero, whose look is his people's ("Content names").
 */
interface OfPeople {
  readonly tribe?: string | undefined;
}

/** The people a thing that stores `tribe` is of on a seat of people `seatTribe`. */
export const peopleOnSeat = (tribe: string | undefined, seatTribe: string | undefined): string | undefined =>
  tribe ?? seatTribe;

/** Whether stored `tribe` names the seat's own people `seatTribe`, which only a thing that names its
 *  own (`namesOwn`, a hero) may write. */
export const namesOwnPeople = (
  tribe: string | undefined,
  seatTribe: string | undefined,
  namesOwn = false,
): boolean => tribe !== undefined && tribe === seatTribe && !namesOwn;

/** The tribe a thing of people `tribe` stores on a seat of people `seatTribe`. */
export const storedTribe = (
  tribe: string | undefined,
  seatTribe: string | undefined,
  namesOwn = false,
): string | undefined => (namesOwnPeople(tribe, seatTribe, namesOwn) ? undefined : tribe);

/**
 * The tribe stored `tribe` becomes as the people of its seat goes from `before` to `after`: it stays of
 * the people it was. With `before` undefined it follows its seat, as a thing that names no people
 * follows a change of its seat's tribe ({@link keptPeople}); one that named the new people then names
 * none.
 */
export const tribeOnSeat = (
  tribe: string | undefined,
  before: string | undefined,
  after: string | undefined,
  namesOwn = false,
): string | undefined => storedTribe(tribe ?? before, after, namesOwn);

/**
 * The rule of a seat's change of people from `before` to `after`: it changes who a thing of the seat is
 * only where the new people has him. A thing that names no people follows the seat where `after` has
 * it, else keeps `before` by naming it; one that named `after` names none and a hero keeps his. `after`
 * has a person of `identity` where it offers him, and a vehicle or a ban, given no identity, where it is
 * a people at all. A monster people has no one, so a change to it and back leaves every thing as it was.
 * Returns what the thing passes to {@link tribeOnSeat} as `before`: undefined where it follows.
 */
export function keptPeople(
  people: PeopleIndex,
  before: string | undefined,
  after: string,
  identity?: PersonIdentity,
): string | undefined {
  const has =
    identity === undefined
      ? people.isPeople(after)
      : !('miss' in people.played({ ...identity, tribe: after }, after));
  return has ? undefined : before;
}

/** `thing` storing `tribe`, absent where it is undefined; the very thing where it stores it already. */
export function withStoredTribe<Thing extends OfPeople>(thing: Thing, tribe: string | undefined): Thing {
  if (thing.tribe === tribe && (tribe !== undefined || !('tribe' in thing))) return thing;
  const { tribe: _was, ...rest } = thing;
  // Only the tribe changes, so the thing stays of its shape.
  return (tribe === undefined ? rest : { ...rest, tribe }) as Thing;
}

/** Whether a person or a figure of `profession` names his people though it is the seat's own. */
export const namesOwnAsHero = (profession: string | undefined): boolean => profession === HERO_PROFESSION;

/** A unit or a figure as its seat's people reads it: a monster, a man of no people, or a thing of a
 *  people that a hero's profession names. */
type Seated =
  | { readonly species: string }
  | { readonly noPeople: true }
  | (OfPeople & { readonly profession?: string | undefined; readonly noPeople?: undefined });

/** What a person is of: `seat`, his seat's own people whatever nation it plays, so he follows a change of
 *  the seat's nation before the game starts; `pinned`, the people he was made as. */
export const MEMBERSHIPS = ['seat', 'pinned'] as const;
export type Membership = (typeof MEMBERSHIPS)[number];

/** The membership of the person a unit or a figure makes: pinned for a monster, a man of no people, a
 *  hero and one that names his tribe; of his seat's people for one that names none. */
export function figureMembership(thing: Seated): Membership {
  const read: Seated = thing;
  if ('species' in read || read.noPeople === true) return 'pinned';
  return read.tribe !== undefined || namesOwnAsHero(read.profession) ? 'pinned' : 'seat';
}

/** `thing`, a unit or a figure, on a seat whose people goes from `before` to `after` ({@link tribeOnSeat});
 *  a monster, of no seat's people, and a man of no people as they are. */
export function onSeatPeople<Thing extends Seated>(
  thing: Thing,
  before: string | undefined,
  after: string | undefined,
): Thing {
  const read: Seated = thing;
  if ('species' in read || read.noPeople === true) return thing;
  const tribe = tribeOnSeat(read.tribe, before, after, namesOwnAsHero(read.profession));
  // A thing of a people holds `tribe`, so it stays of its shape with another.
  return withStoredTribe(thing as Thing & OfPeople, tribe);
}
