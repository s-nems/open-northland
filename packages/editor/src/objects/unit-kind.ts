import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import { type CrewRules, withoutLostCrews } from './crew.js';
import { type FamilyRules, ignoredLines } from './family.js';
import { type LinkRole, type LinkRules, linkIndex } from './links.js';
import { type OwnedUnit, setJob, type TradeRules } from './owned.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;
type Vehicle = Extract<OwnedUnit, { readonly kind: 'vehicle' }>;

/** What a person's change of people reads: what his trade lets him hold, and what makes his home,
 *  workplace, family and crew place. */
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

/**
 * `script` with person `id` of people `tribe` in trade `job`, everything else of him kept where it still
 * holds: the goods and the body of his own the trade may not take go as a change of trade takes them
 * (`setJob`), and so do the links to his home and workplace, the family lines and the crew place the game
 * took before and would leave out now. Unchanged for a unit that is no person or already is so.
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
  if (unit?.kind !== 'person' || (unit.tribe === tribe && unit.job === job)) return none;
  let next: ScriptDocument = {
    ...script,
    units: script.units.map((each, index) => (index === at ? { ...unit, tribe } : each)),
  };
  next = setJob(next, id, job, rules.trade);
  const changed = next.units[at];
  if (changed?.kind !== 'person') return none;
  const before = linkIndex(script, rules.links).of(id);
  const lost = linkIndex(next, rules.links)
    .of(id)
    .filter((link, index) => link.refused !== null && before[index]?.refused === null);
  let person: Person = changed;
  if (lost.length > 0) {
    const gone = new Set(lost.map((link) => link.building));
    const { attachedTo: held, ...rest } = person;
    const kept = (held ?? []).filter((building) => !gone.has(building));
    person = kept.length === 0 ? rest : { ...rest, attachedTo: kept };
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
    crew: crews.lost.includes(id),
    job: person.job === unit.job ? null : person.job,
    equipment: heldGoods(person) < heldGoods(unit),
    body:
      (unit.hitpoints !== undefined && person.hitpoints === undefined) ||
      (unit.scalePct !== undefined && person.scalePct === undefined),
    links: lost.flatMap((link) => (link.role === null ? [] : [link.role])),
    family: dropped.length,
  };
}

/** What a vehicle type carries: the goods it takes and how many units of them in all. */
export interface CargoRoom {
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
  readonly dropped: readonly { readonly good: string; readonly count: number }[];
} {
  const kept: { good: string; count: number }[] = [];
  const dropped: { good: string; count: number }[] = [];
  let aboard = 0;
  for (const row of vehicle.stock ?? []) {
    const stowed = cargo?.goods.has(row.good) === true ? Math.min(row.count, cargo.room - aboard) : 0;
    aboard += stowed;
    if (stowed > 0) kept.push({ good: row.good, count: stowed });
    if (stowed < row.count) dropped.push({ good: row.good, count: row.count - stowed });
  }
  const { stock: _, ...rest } = vehicle;
  return {
    unit: kept.length === 0 ? { ...rest, vehicle: type } : { ...rest, vehicle: type, stock: kept },
    dropped,
  };
}

/** `script` with animal `id` of species `species`, its owner, group and behaviour kept; the very script
 *  where it is no animal or already of that species. */
export function setSpecies(script: ScriptDocument, id: UnitId, species: string): ScriptDocument {
  const at = script.units.findIndex((unit) => unit.id === id);
  const unit = script.units[at];
  if (unit?.kind !== 'animal' || unit.species === species) return script;
  return {
    ...script,
    units: script.units.map((each, index) => (index === at ? { ...unit, species } : each)),
  };
}
