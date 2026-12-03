import {
  CIVILIAN_PROFESSION,
  type Figure,
  HERO_PROFESSION,
  type PeopleIndex,
  type PersonIdentity,
  type PlayedPair,
} from '@open-northland/data';
import type { Monster, Person, ScriptDocument } from '@open-northland/map-format';

type Unit = ScriptDocument['units'][number];
/** A unit as it is placed, its id and node not yet given. */
type New<Each> = Each extends unknown ? Omit<Each, 'id' | 'hx' | 'hy'> : never;

/** Whether `unit` is a person or a monster: what the game moves as a human, a people group holds and a
 *  group's name names. */
export const isFigure = (unit: Unit): unit is Person | Monster =>
  unit.kind === 'person' || unit.kind === 'monster';
/** A person of a people, as a figure names him. */
type PersonFigure = Exclude<Figure, { readonly species: string }>;

/** The job slug the content plays a placed person as, by which its rules know him; undefined for a man
 *  of no people and for one the content has no job for. */
export type JobOf = (person: Person) => string | undefined;

/** The identity `person` holds: his profession with what tells it apart, a soldier's weapon from his
 *  equipment. Undefined for a man of no people. */
export function identityOf(person: Person): PersonIdentity | undefined {
  if (person.noPeople === true) return undefined;
  const { profession, hero, stage, sex, equipment } = person;
  return { profession, hero, stage, sex, weapon: equipment?.weapon };
}

/** The job the content plays an identity as: a soldier's class is the one his weapon gives in every
 *  people that binds it, so the job does not wait for his tribe. */
export function jobOfIdentity(
  identity: PersonIdentity,
  people: PeopleIndex,
  tribe?: string,
): string | undefined {
  return (tribe === undefined ? undefined : people.jobOf(identity, tribe)) ?? people.jobOf(identity);
}

/** The {@link JobOf} of the content's people. */
export function jobOfPerson(people: PeopleIndex): JobOf {
  return (person) => {
    const identity = identityOf(person);
    return identity === undefined ? undefined : jobOfIdentity(identity, people, person.tribe);
  };
}

/** The tribe and job the content plays `figure` as on a seat of people `seatTribe`. Where the people
 *  does not offer the person, the pair it would be; undefined for a species or a profession the content
 *  lacks, and for a person of no people on a seat without one. */
export function pairOfFigure(
  figure: Figure,
  seatTribe: string | undefined,
  people: PeopleIndex,
): PlayedPair | undefined {
  const played = people.played(figure, seatTribe);
  if (!('miss' in played)) return played;
  if ('species' in figure) return undefined;
  const tribe = figure.tribe ?? seatTribe;
  const job = jobOfIdentity(figure, people, tribe);
  return tribe === undefined || job === undefined ? undefined : { tribe, job };
}

/** The species a monster tribe stands as where its form is not told: the tribe's own, else its first. */
function speciesOf(tribe: string, people: PeopleIndex): string | undefined {
  const forms = people.species.filter((species) => {
    const played = people.played({ species }, undefined);
    return !('miss' in played) && played.tribe === tribe;
  });
  return forms.includes(tribe) ? tribe : forms[0];
}

/** `identity` as a figure of people `tribe` on a seat of `seatTribe`: the tribe left out where it is the
 *  seat's own, which a hero names all the same. */
function figureOf(
  identity: PersonIdentity,
  tribe: string | undefined,
  seatTribe: string | undefined,
): PersonFigure {
  const { profession, hero, stage, sex, weapon } = identity;
  const named = tribe !== undefined && (tribe !== seatTribe || profession === HERO_PROFESSION);
  return {
    ...(named ? { tribe } : {}),
    profession,
    ...(hero === undefined ? {} : { hero }),
    ...(stage === undefined ? {} : { stage }),
    ...(sex === undefined ? {} : { sex }),
    ...(weapon === undefined ? {} : { weapon }),
  };
}

/**
 * The figure that names `pair` on a seat of people `seatTribe`: a monster by its species, a person by
 * his identity. A person his people does not offer is named all the same, for the check to show, and a
 * monster tribe without the form stands as its own species. Undefined for an animal's tribe, a tribe
 * the content lacks and a job no person is played as.
 */
export function figureOfPair(
  pair: PlayedPair,
  seatTribe: string | undefined,
  people: PeopleIndex,
): Figure | undefined {
  const named = people.named(pair, seatTribe);
  if (!('miss' in named)) return named;
  if (named.miss !== 'unoffered') return undefined;
  if (!people.isPeople(pair.tribe)) {
    const species = speciesOf(pair.tribe, people);
    return species === undefined ? undefined : { species };
  }
  const identity = people.identityOf(pair.job, pair.tribe) ?? people.identityOf(pair.job);
  return identity === undefined ? undefined : figureOf(identity, pair.tribe, seatTribe);
}

/** The figure of people `tribe` a line or a task takes before its trade is picked: a grown man, or the
 *  monster of a monster's tribe. */
export function firstFigure(
  tribe: string,
  seatTribe: string | undefined,
  people: PeopleIndex,
): Figure | undefined {
  if (people.isPeople(tribe)) return figureOf({ profession: CIVILIAN_PROFESSION }, tribe, seatTribe);
  const species = speciesOf(tribe, people);
  return species === undefined ? undefined : { species };
}

/**
 * `figure` after a pick of a people, a trade or both, as the content plays them, on a seat of people
 * `seatTribe`: the other half kept, and a people picked before any trade taking a grown man or its
 * monster. A figure not yet filled takes the seat's people. Undefined where the pick names nobody, as a
 * hero without a people does.
 */
export function figureWith(
  figure: Figure | undefined,
  pick: { readonly tribe?: string | undefined; readonly job?: string | undefined },
  seatTribe: string | undefined,
  people: PeopleIndex,
): Figure | undefined {
  const was = figure === undefined ? undefined : pairOfFigure(figure, seatTribe, people);
  const named = figure === undefined || 'species' in figure ? undefined : figure.tribe;
  const tribe = pick.tribe ?? was?.tribe ?? named ?? seatTribe;
  const job = pick.job ?? was?.job;
  if (tribe === undefined) {
    const identity = job === undefined ? undefined : people.identityOf(job);
    return identity === undefined || identity.profession === HERO_PROFESSION
      ? undefined
      : figureOf(identity, undefined, seatTribe);
  }
  const made = job === undefined ? undefined : figureOfPair({ tribe, job }, seatTribe, people);
  return made ?? (pick.job === undefined ? firstFigure(tribe, seatTribe, people) : undefined);
}

/** `figure` on a seat of people `seatTribe`, which a figure that names no people follows: a people it
 *  names is left out once it is the seat's own, as a hero names his all the same. */
export function figureOfSeat<Named extends Figure>(figure: Named, seatTribe: string | undefined): Named {
  if ('species' in figure || figure.tribe === undefined) return figure;
  if (figure.tribe !== seatTribe || figure.profession === HERO_PROFESSION) return figure;
  const { tribe: _own, ...rest } = figure;
  // Only the tribe goes, so the figure stays of its form.
  return rest as Named;
}

/** `person` holding the identity of `figure`, every other field kept; his weapon is the figure's. */
export function withIdentity(person: Person, figure: PersonFigure): Person {
  const {
    tribe: _tribe,
    profession: _profession,
    hero: _hero,
    stage: _stage,
    sex: _sex,
    noPeople: _none,
    equipment,
    ...rest
  } = person;
  const { weapon: _weapon, ...held } = equipment ?? {};
  const { tribe, profession, hero, stage, sex, weapon } = figure;
  const kit = { ...(weapon === undefined ? {} : { weapon }), ...held };
  return {
    ...rest,
    ...(tribe === undefined ? {} : { tribe }),
    profession,
    ...(hero === undefined ? {} : { hero }),
    ...(stage === undefined ? {} : { stage }),
    ...(sex === undefined ? {} : { sex }),
    ...(Object.keys(kit).length === 0 ? {} : { equipment: kit }),
  };
}

/** `person` as the tribe and job of `pair` on a seat of people `seatTribe`; undefined where the pair
 *  names no person, as a monster's does. */
export function personAs(
  person: Person,
  pair: PlayedPair,
  seatTribe: string | undefined,
  people: PeopleIndex,
): Person | undefined {
  const figure = figureOfPair(pair, seatTribe, people);
  return figure === undefined || 'species' in figure ? undefined : withIdentity(person, figure);
}

/** The people `unit` is of: the one it names, else its seat's. */
export function tribeOfUnit(
  unit: { readonly tribe?: string | undefined },
  seatTribe: string | undefined,
): string | undefined {
  return unit.tribe ?? seatTribe;
}

/** A person, a monster or a vehicle a seat owns, which is of a people or a species. */
type OfPeople = Extract<Unit, { readonly kind: 'person' | 'vehicle' }>;

/** `unit` on a seat of people `seatTribe` in place of one of `before`: of the people it was, named only
 *  where it is not the seat's own, as a hero names his all the same; a man of no people as he was. */
export function unitOnSeat<Owned extends OfPeople>(
  unit: Owned,
  before: string | undefined,
  seatTribe: string | undefined,
): Owned {
  if (unit.kind === 'person' && unit.noPeople === true) return unit;
  const tribe = unit.tribe ?? before;
  const named = unit.kind === 'person' && unit.profession === HERO_PROFESSION;
  const keeps = tribe !== undefined && (named || tribe !== seatTribe);
  if (keeps ? unit.tribe === tribe : unit.tribe === undefined) return unit;
  const { tribe: _named, ...rest } = unit;
  // Only the tribe changes, so the unit stays of its kind.
  return (keeps ? { ...rest, tribe } : rest) as Owned;
}

/** The tribe and job the content plays a placed person or monster as; undefined for a man of no people
 *  and for one the content has no job for. */
export function pairOfUnit(
  unit: Person | Monster,
  seatTribe: string | undefined,
  people: PeopleIndex,
): PlayedPair | undefined {
  if (unit.kind === 'monster') return pairOfFigure({ species: unit.species }, seatTribe, people);
  const identity = identityOf(unit);
  return identity === undefined
    ? undefined
    : pairOfFigure({ tribe: unit.tribe, ...identity }, seatTribe, people);
}

/** A new person or monster of `seat`, whose people is `seatTribe`, that the content plays as `pair`;
 *  undefined for a pair that names nobody. A soldier holds the weapon of his class. */
export function placedAs(
  pair: PlayedPair,
  seat: Person['seat'],
  seatTribe: string | undefined,
  people: PeopleIndex,
): New<Person> | New<Monster> | undefined {
  const figure = figureOfPair(pair, seatTribe, people);
  if (figure === undefined) return undefined;
  if ('species' in figure) return { kind: 'monster', seat, species: figure.species };
  const { weapon, ...who } = figure;
  return { kind: 'person', seat, ...who, ...(weapon === undefined ? {} : { equipment: { weapon } }) };
}
