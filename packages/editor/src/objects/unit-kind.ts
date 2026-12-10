import type { PersonIdentity } from '@open-northland/data';
import { peopleOnSeat } from '@open-northland/data';
import type { Monster, Person, ScriptDocument, UnitId } from '@open-northland/map-format';
import { seatTribes } from '@open-northland/map-format';
import { type CrewRules, crewOf, withoutLostCrews } from './crew.js';
import { type FamilyRules, ignoredLines } from './family.js';
import { type LinkRole, type LinkRules, linkIndex, relinked } from './links.js';
import { fittedToJob, type OwnedUnit, type TradeRules } from './owned.js';
import { figureOfPair, jobOfIdentity, pairOfUnit, withIdentity } from './played.js';

type Vehicle = Extract<OwnedUnit, { readonly kind: 'vehicle' }>;

/** What a person's change of people reads: what his trade lets him hold with the content's people, and
 *  what makes his home, workplace, family and crew place. */
export interface PeopleRules {
  readonly trade: TradeRules;
  readonly links: LinkRules;
  readonly family: FamilyRules;
  readonly crew: CrewRules;
}

/** A person's change of people and what it took away: the trade he took in place of his own (null where he
 *  kept it), whether goods of his equipment or his own body went, the home and workplace links and the
 *  family lines the game no longer takes, and whether his place in a vehicle's crew went. */
export interface PeopleChange {
  readonly script: ScriptDocument;
  readonly job: string | null;
  readonly equipment: boolean;
  readonly body: boolean;
  readonly links: readonly LinkRole[];
  readonly family: number;
  readonly crew: boolean;
}

/** What a people offers a person, as „Postaw” places him. */
export interface PeopleTrades {
  /** The one trade of monster people `tribe`; undefined for a people of trades. */
  monster(tribe: string): string | undefined;
  /** Whether a person of people `tribe` may be of trade `job`: a life stage, a hero of it or a trade it
   *  takes up. */
  offers(tribe: string, job: string): boolean;
  /** The grown life stage of a woman, or of a man, a trade of neither. */
  grown(female: boolean): string | undefined;
  /** Whether trade `job` is a woman's. */
  female(job: string): boolean;
}

/** The trade a person of trade `job` has as one of people `tribe`: a monster's one trade, else his own
 *  where the people offers it, else the grown life stage of his sex. */
export function jobAs(job: string, tribe: string, trades: PeopleTrades): string {
  const monster = trades.monster(tribe);
  if (monster !== undefined) return monster;
  if (trades.offers(tribe, job)) return job;
  return trades.grown(trades.female(job)) ?? job;
}

const heldGoods = (person: Person): number => {
  const { equipment } = person;
  if (equipment === undefined) return 0;
  return (
    [equipment.armor, equipment.boots, equipment.tool].filter((good) => good !== undefined).length +
    (equipment.misc?.length ?? 0)
  );
};

/** `person` as a monster of `species`: what a monster holds of him kept, his node, owner, group,
 *  behavior and body. */
function monsterOf(person: Person, species: string): Monster {
  const { id, label, hx, hy, seat, group, behavior, hitpoints, scalePct, frostBlows } = person;
  return {
    id,
    kind: 'monster',
    ...(label === undefined ? {} : { label }),
    hx,
    hy,
    seat,
    species,
    ...(group === undefined ? {} : { group }),
    ...(behavior === undefined ? {} : { behavior }),
    ...(hitpoints === undefined ? {} : { hitpoints }),
    ...(scalePct === undefined ? {} : { scalePct }),
    ...(frostBlows === undefined ? {} : { frostBlows }),
  };
}

/** `monster` as a person of `profession`, everything a monster holds kept. */
function personOf(monster: Monster, profession: string): Person {
  const { kind: _kind, species: _species, ...held } = monster;
  return { ...held, kind: 'person', profession };
}

/** Whether family line `line` names unit `id`. */
const namesUnit = (line: ScriptDocument['families'][number], id: UnitId): boolean =>
  line.kind === 'couple' ? line.woman === id || line.man === id : line.child === id || line.mother === id;

/**
 * `script` with person or monster `id` of people `tribe` in trade `job`, the pair the content plays him
 * as, written as the person or the monster that names it; everything else of him kept where it still
 * holds. The goods and the body of his own the trade may not take go (`fittedToJob`), and so do the
 * links to his home and workplace, the family lines and the crew place the game took before and would
 * leave out now. A person who becomes a monster keeps his node, owner, group,
 * behavior and body alone. Unchanged for a unit that is neither, a man of no people, a pair that names
 * nobody, or one who is so already.
 */
export function setPeople(
  script: ScriptDocument,
  id: UnitId,
  tribe: string,
  job: string,
  rules: PeopleRules,
): PeopleChange {
  const at = script.units.findIndex((unit) => unit.id === id);
  const unit = script.units[at];
  const none = { script, job: null, equipment: false, body: false, links: [], family: 0, crew: false };
  if ((unit?.kind !== 'person' && unit?.kind !== 'monster') || (unit.kind === 'person' && unit.noPeople))
    return none;
  const { people } = rules.trade;
  const own = seatTribes(script)(unit.seat);
  const was = pairOfUnit(unit, own, people);
  if (was?.tribe === tribe && was.job === job) return none;
  const figure = figureOfPair({ tribe, job }, own, people);
  if (figure === undefined) return none;
  const taken = was?.job === job ? null : job;
  const put = (next: ScriptDocument['units'][number]): ScriptDocument => ({
    ...script,
    units: script.units.map((each, index) => (index === at ? next : each)),
  });
  if ('species' in figure) {
    if (unit.kind === 'monster')
      return { ...none, script: put({ ...unit, species: figure.species }), job: taken };
    const skipped = ignoredLines(script, rules.family);
    const kept = script.families.filter((line) => !namesUnit(line, id));
    const lines = script.families.filter((line, index) => namesUnit(line, id) && !skipped.has(index));
    const { crews } = unit;
    const seated =
      crews !== undefined &&
      crewOf(script, crews.vehicle, rules.crew).some(
        (member) => member.person.id === id && member.refused === null,
      );
    return {
      script: { ...put(monsterOf(unit, figure.species)), families: kept },
      job: taken,
      equipment: heldGoods(unit) > 0,
      body: false,
      links: linkIndex(script, rules.links)
        .of(id)
        .flatMap((link) => (link.refused === null ? [link.role] : [])),
      family: lines.length,
      crew: seated,
    };
  }
  const base = unit.kind === 'monster' ? personOf(unit, figure.profession) : unit;
  let next = put(fittedToJob(withIdentity(base, figure), job, rules.trade));
  const changed = next.units[at];
  if (changed?.kind !== 'person') return none;
  const before = linkIndex(script, rules.links).of(id);
  const lost = linkIndex(next, rules.links)
    .of(id)
    .filter((link, index) => link.refused !== null && before[index]?.refused === null);
  let person: Person = changed;
  if (lost.length > 0) {
    const gone = new Set(lost.map((link) => link.building));
    person = relinked(person, (building) => (gone.has(building) ? undefined : building));
    next = { ...next, units: next.units.map((each, index) => (index === at ? person : each)) };
  }
  const skipped = ignoredLines(script, rules.family);
  const dropped = [...ignoredLines(next, rules.family)].filter((line) => !skipped.has(line));
  if (dropped.length > 0) {
    const gone = new Set(dropped);
    next = { ...next, families: next.families.filter((_, line) => !gone.has(line)) };
  }
  const crews = withoutLostCrews(script, next, rules.crew);
  return {
    script: crews.script,
    job: taken,
    equipment: unit.kind === 'person' && heldGoods(person) < heldGoods(unit),
    body:
      (unit.hitpoints !== undefined && person.hitpoints === undefined) ||
      (unit.scalePct !== undefined && person.scalePct === undefined),
    links: lost.flatMap((link) => (link.role === null ? [] : [link.role])),
    family: dropped.length,
    crew: crews.lost.includes(id),
  };
}

/**
 * `script` with person `id` of his people holding `identity`, as {@link setPeople} gives him the job his
 * people plays it as: what the new job may not take goes with it in the one change. Unchanged for a man
 * of no people, a unit that is no person, and an identity his people has no job for.
 */
export function setIdentity(
  script: ScriptDocument,
  id: UnitId,
  identity: PersonIdentity,
  rules: PeopleRules,
): PeopleChange {
  const unit = script.units.find((each) => each.id === id);
  const none = { script, job: null, equipment: false, body: false, links: [], family: 0, crew: false };
  if (unit?.kind !== 'person' || unit.noPeople === true) return none;
  const tribe = peopleOnSeat(unit.tribe, seatTribes(script)(unit.seat));
  const job = tribe === undefined ? undefined : jobOfIdentity(identity, rules.trade.people, tribe);
  return tribe === undefined || job === undefined ? none : setPeople(script, id, tribe, job, rules);
}

/** What a vehicle type carries: the goods it takes and how many units of them in all. */
interface CargoRoom {
  readonly room: number;
  readonly goods: ReadonlySet<string>;
}

/**
 * `vehicle` of type `type` with of its cargo what that type stows, as the game stows a map's cargo: the
 * rows in order, each taking what those before it left of the room, a good the type does not carry taking
 * none, and nothing for a type that carries nothing (`cargo` undefined); and how much of each good it no
 * longer carries.
 */
export function withVehicleType(
  vehicle: Vehicle,
  type: string,
  cargo: CargoRoom | undefined,
): {
  readonly unit: Vehicle;
  readonly dropped: readonly { readonly good: string; readonly amount: number }[];
} {
  const kept: { good: string; amount: number }[] = [];
  const dropped: { good: string; amount: number }[] = [];
  let aboard = 0;
  for (const row of vehicle.stock ?? []) {
    const stowed = cargo?.goods.has(row.good) === true ? Math.min(row.amount, cargo.room - aboard) : 0;
    aboard += stowed;
    if (stowed > 0) kept.push({ good: row.good, amount: stowed });
    if (stowed < row.amount) dropped.push({ good: row.good, amount: row.amount - stowed });
  }
  const { stock: _, ...rest } = vehicle;
  return {
    unit: kept.length === 0 ? { ...rest, vehicleType: type } : { ...rest, vehicleType: type, stock: kept },
    dropped,
  };
}

/** `script` with animal or monster `id` of species `species`, its owner, group and behaviour kept; the
 *  very script where it is neither or already of that species. */
export function setSpecies(script: ScriptDocument, id: UnitId, species: string): ScriptDocument {
  const at = script.units.findIndex((unit) => unit.id === id);
  const unit = script.units[at];
  if ((unit?.kind !== 'animal' && unit?.kind !== 'monster') || unit.species === species) return script;
  return {
    ...script,
    units: script.units.map((each, index) => (index === at ? { ...unit, species } : each)),
  };
}
