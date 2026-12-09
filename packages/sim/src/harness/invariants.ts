import { type ContentSet, foldsHero, foldsPerson, heroJob, isHeroine } from '@open-northland/data';
import {
  Age,
  AtomicClock,
  Building,
  CurrentAtomic,
  Engagement,
  Female,
  HaulingCart,
  Hero,
  HuntFocus,
  Monster,
  PathFollow,
  PathRoute,
  Person,
  Position,
  Rider,
  Settler,
  SettlerNeeds,
  SettlerProgress,
  Stockpile,
  stockpileEntries,
  TradeShip,
  Vehicle,
  VehicleDrive,
  VehicleMarchRoute,
  VehicleRoute,
  VehicleStock,
  vehicleCommander,
} from '../components/index.js';
import { lookById } from '../core/content-index/looks.js';
import { contentIndex, stageOfLevel } from '../core/content-index.js';
import { ONE } from '../core/fixed.js';
import type { Component, World } from '../ecs/world.js';
import { NEED_OVERFILL_FLOOR } from '../systems/lifecycle/needs/index.js';
import { isAnimalTribe, isMonsterTribe, isTraderJob } from '../systems/readviews/index.js';
import { isShipVehicle } from '../systems/readviews/vehicles.js';
import { worksWithHaulingCart } from '../systems/vehicles/hauling-cart.js';
import { playerPlacementRulesValid } from './player-placement-invariant.js';

/**
 * A property that must hold after every tick, returning one message per violation and an empty list
 * when the world is sound. Run through `Simulation.checkInvariants()`.
 */
export type Invariant = (world: World, content: ContentSet) => string[];

/** Stock ceiling past which an amount is an over/underflow artefact rather than a plausible pile. */
const IMPLAUSIBLE_STOCK = 0x7fffffff;

/** The settler needs clamped into `[NEED_OVERFILL_FLOOR, ONE]`; the invariant catches a leak past the
 *  clamp, at either end. */
const CLAMPED_NEEDS = ['hunger', 'fatigue', 'piety', 'enjoyment'] as const;

/** No stock amount is negative or implausibly large (catches over/underflow in production/transport). */
const stockNonNegative: Invariant = (world) => {
  const out: string[] = [];
  for (const e of world.query(Stockpile)) {
    for (const [good, amount] of stockpileEntries(world.get(e, Stockpile))) {
      if (amount < 0) out.push(`entity ${e}: negative stock of good ${good} (${amount})`);
      if (amount > IMPLAUSIBLE_STOCK) out.push(`entity ${e}: implausible stock of good ${good} (${amount})`);
    }
  }
  return out;
};

/** Every {@link CLAMPED_NEEDS} need stays within `[NEED_OVERFILL_FLOOR, ONE]`. */
const needsInRange: Invariant = (world) => {
  const out: string[] = [];
  for (const e of world.query(SettlerNeeds)) {
    const s = world.get(e, SettlerNeeds);
    for (const need of CLAMPED_NEEDS) {
      const v = s[need];
      if (v < NEED_OVERFILL_FLOOR || v > ONE) out.push(`entity ${e}: ${need} out of range (${v})`);
    }
  }
  return out;
};

/** Every incrementally-maintained World cache re-derives to its live value. */
const cachesCoherent: Invariant = (world) => world.verifyCaches();

/** Building construction progress stays sane, and each building stands as a look of its type at a stage the
 *  look draws: its level is its type's rung on the content's `upgradeTarget` chain plus that stage, so
 *  content bounds it, however long the chain. */
const buildingSane: Invariant = (world, content) => {
  const out: string[] = [];
  const looks = contentIndex(content).looks;
  for (const e of world.query(Building)) {
    const b = world.get(e, Building);
    if (b.built < 0 || b.built > ONE) out.push(`entity ${e}: built out of range (${b.built})`);
    const levelValid = Number.isInteger(b.level) && b.level >= 0;
    if (!levelValid) out.push(`entity ${e}: level out of range (${b.level})`);
    const look = lookById(looks, b.look);
    if (look === undefined) out.push(`entity ${e}: look ${b.look} names no row`);
    else if (look.typeId !== b.buildingType) {
      out.push(`entity ${e}: look ${b.look} is of type ${look.typeId}, not ${b.buildingType}`);
    } else if (levelValid && stageOfLevel(contentIndex(content), look, b.level) === undefined) {
      out.push(`entity ${e}: look ${b.look} draws no stage at level ${b.level}`);
    }
  }
  return out;
};

/**
 * A hunter's prey hold never outlives its {@link Engagement}. Only the consuming branch reaps the hold,
 * so a seam that sheds the engagement alone would strand a dead entity id in the state hash.
 */
const preyHoldWithinEngagement: Invariant = (world) => {
  const out: string[] = [];
  for (const e of world.query(HuntFocus)) {
    if (!world.has(e, Engagement)) out.push(`entity ${e}: HuntFocus without an Engagement`);
  }
  return out;
};

/**
 * A {@link Settler} carries {@link Person} exactly when its tribe has no `[animaltype]` record, and a
 * {@link Person} always carries a {@link Settler}, which every `query(Person, …)` sweep reads. The
 * `addPerson`/`addWildlife` constructors keep both true.
 *
 * The rule keys on the animal record: a monster tribe has none, which makes its people persons of a
 * species ({@link Monster}) rather than a third personhood state.
 */
const personhoodMatchesTribe: Invariant = (world, content) => {
  const out: string[] = [];
  for (const e of world.query(Settler)) {
    const tribe = world.get(e, Settler).tribe;
    if (world.has(e, Person) === isAnimalTribe(content, tribe)) {
      out.push(`entity ${e}: tribe ${tribe} ${world.has(e, Person) ? 'has' : 'lacks'} Person`);
    }
  }
  for (const e of world.query(Person)) {
    if (!world.has(e, Settler)) out.push(`entity ${e}: Person without a Settler`);
  }
  return out;
};

/** A settler holds {@link Hero} exactly when its profession is the hero profession, and it names a hero
 *  the content plays: the profession says a person is a hero, the component which one. */
const heroMatchesProfession: Invariant = (world, content) => {
  const out: string[] = [];
  for (const e of world.query(Settler)) {
    const jobType = world.get(e, Settler).jobType;
    const hero = world.tryGet(e, Hero)?.hero;
    if (foldsHero(content, jobType) !== (hero !== undefined))
      out.push(`entity ${e}: job ${jobType} ${hero === undefined ? 'lacks' : 'holds'} a Hero`);
    else if (hero !== undefined && heroJob(content, hero) === undefined)
      out.push(`entity ${e}: hero ${hero} names no hero the content plays`);
  }
  return out;
};

/** A settler holds {@link Monster} exactly when it is a person of a monster tribe, holds no profession then,
 *  and names a species of its own tribe: the tribe says a person is a monster, the component which. */
const monsterMatchesSpecies: Invariant = (world, content) => {
  const out: string[] = [];
  for (const e of world.query(Settler)) {
    const { tribe, jobType } = world.get(e, Settler);
    const species = world.tryGet(e, Monster)?.species;
    const monster = world.has(e, Person) && isMonsterTribe(content, tribe);
    if (monster !== (species !== undefined))
      out.push(`entity ${e}: tribe ${tribe} ${species === undefined ? 'lacks' : 'holds'} a Monster`);
    else if (species !== undefined && jobType !== null)
      out.push(`entity ${e}: monster of species ${species} holds job ${jobType}`);
    else if (species !== undefined && contentIndex(content).species.get(species)?.tribe !== tribe)
      out.push(`entity ${e}: species ${species} is no species of tribe ${tribe}`);
  }
  return out;
};

/** A stage ({@link Age}) and a sex ({@link Female}) stand only beside a profession that folds them, and a
 *  hero is a woman exactly when his hero is a heroine: a trade, a soldier, a monster or a person of no
 *  profession is grown and a man. */
const stageAndSexFolded: Invariant = (world, content) => {
  const out: string[] = [];
  for (const e of world.query(Settler)) {
    const jobType = world.get(e, Settler).jobType;
    if (foldsPerson(content, jobType)) continue;
    const hero = world.tryGet(e, Hero)?.hero;
    const female = world.has(e, Female);
    if (world.has(e, Age)) out.push(`entity ${e}: job ${jobType} holds a stage`);
    if (hero === undefined ? female : female !== isHeroine(content, hero))
      out.push(`entity ${e}: job ${jobType} ${female ? 'holds' : 'lacks'} the female sex`);
  }
  return out;
};

/** Only a person who is neither a hero nor a monster is of his seat's people: a hero keeps his people and
 *  a monster its kind, and an animal has no seat's people. */
const seatMembershipOfPeople: Invariant = (world) => {
  const out: string[] = [];
  for (const e of world.query(Settler)) {
    if (world.get(e, Settler).membership !== 'seat') continue;
    const what = !world.has(e, Person)
      ? 'an animal'
      : world.has(e, Hero)
        ? 'a hero'
        : world.has(e, Monster)
          ? 'a monster'
          : undefined;
    if (what !== undefined) out.push(`entity ${e}: ${what} of its seat's people`);
  }
  return out;
};

/** Components split so a hot write does not re-fold a rarely written payload, which exist together. */
const SPLIT_PAIRS: readonly (readonly [Component<unknown>, Component<unknown>])[] = [
  [PathFollow, PathRoute],
  [Settler, SettlerProgress],
  [Settler, SettlerNeeds],
  [CurrentAtomic, AtomicClock],
];

/** Each {@link SPLIT_PAIRS} half is present exactly when the other is. */
const splitHalvesPaired: Invariant = (world) => {
  const out: string[] = [];
  for (const pair of SPLIT_PAIRS) {
    for (const [held, partner] of [pair, [pair[1], pair[0]] as const]) {
      for (const e of world.query(held)) {
        if (!world.has(e, partner)) out.push(`entity ${e}: ${held.name} without a ${partner.name}`);
      }
    }
  }
  return out;
};

/** A running atomic is an in-place action: a walker that keeps its route while one plays slides along it
 *  in the action's clip. A frozen body is the one exception: movement holds its route until it thaws. */
const atomicStandsStill: Invariant = (world) => {
  const out: string[] = [];
  for (const e of world.query(CurrentAtomic)) {
    const atomic = world.get(e, CurrentAtomic);
    if (atomic.effect.kind === 'frozen') continue;
    if (world.has(e, PathFollow)) {
      out.push(`entity ${e}: atomic ${atomic.atomicId} runs while following a path`);
    }
  }
  return out;
};

/** A vehicle's route lives with its drive or its goto held for the crew, and a kept march route with its
 *  march, so neither outlives what it was found for into saves and hashes. */
const vehicleRoutesOwned: Invariant = (world) => {
  const out: string[] = [];
  for (const e of world.query(VehicleRoute)) {
    if (world.has(e, VehicleDrive) || world.tryGet(e, Vehicle)?.heldGoal != null) continue;
    out.push(`entity ${e}: VehicleRoute with neither a drive nor a held goal`);
  }
  for (const e of world.query(VehicleMarchRoute)) {
    if (world.tryGet(e, Vehicle)?.march != null) continue;
    out.push(`entity ${e}: VehicleMarchRoute without a march`);
  }
  return out;
};

/** A hauling cart and its puller name each other, a taken cart stands nowhere and rides no ship, and a
 *  cart nobody pulls names no hauler, so no exit path leaves a one-sided link behind. */
const haulingCartsLinked: Invariant = (world, content) => {
  const out: string[] = [];
  for (const e of world.query(HaulingCart)) {
    const held = world.get(e, HaulingCart);
    if (!worksWithHaulingCart(world, content, e)) {
      out.push(`entity ${e}: holds hauling cart ${held.vehicle} without being a posted carrier or a trader`);
    }
    const state = world.tryGet(held.vehicle, Vehicle);
    if (state === undefined || state.hauler !== e) {
      out.push(`entity ${e}: HaulingCart names vehicle ${held.vehicle}, which does not name it back`);
      continue;
    }
    if (held.taken && (world.has(held.vehicle, Position) || state.carrier !== null)) {
      out.push(`entity ${e}: taken hauling cart ${held.vehicle} stands on the map or rides a ship`);
    }
    if (held.taken && held.parked) {
      out.push(`entity ${e}: hauling cart ${held.vehicle} is both in hand and parked`);
    }
    if (held.lift !== null && (held.taken || !world.has(held.vehicle, Position))) {
      out.push(`entity ${e}: hauling cart ${held.vehicle} is in a lift while in hand or off the map`);
    }
    if (state.carrier !== null && world.tryGet(e, Rider)?.vehicle !== state.carrier) {
      out.push(`entity ${e}: hauling cart ${held.vehicle} rides a ship without its puller aboard`);
    }
  }
  for (const e of world.query(Vehicle)) {
    const hauler = world.get(e, Vehicle).hauler;
    if (hauler === null) continue;
    const pulls = world.tryGet(hauler, HaulingCart)?.vehicle === e;
    if (!pulls && world.tryGet(hauler, TradeShip)?.vehicle !== e) {
      out.push(`entity ${e}: hauler ${hauler} neither pulls it nor has it pinned`);
    }
  }
  return out;
};

/** A pinned ship and its trader name each other, the ship is a ship, its commander's slot is the trader's
 *  alone, its lines' `reserved` stays on `current`, helpers' runs being the one record of units under way,
 *  and its hauler link never leads a cart reader astray. */
const tradeShipsLinked: Invariant = (world, content) => {
  const out: string[] = [];
  for (const e of world.query(TradeShip)) {
    const { vehicle } = world.get(e, TradeShip);
    const state = world.tryGet(vehicle, Vehicle);
    if (state === undefined || state.hauler !== e) {
      out.push(`entity ${e}: TradeShip names vehicle ${vehicle}, which does not name it back`);
      continue;
    }
    const type = contentIndex(content).vehicles.get(state.vehicleType);
    if (type === undefined || !isShipVehicle(type)) {
      out.push(`entity ${e}: TradeShip names vehicle ${vehicle}, which is no ship`);
    }
    if (!isTraderJob(content, world.tryGet(e, Settler)?.jobType ?? null)) {
      out.push(`entity ${e}: holds trade ship ${vehicle} without being a trader`);
    }
    const commander = vehicleCommander(state);
    if (commander !== null && commander !== e) {
      out.push(`entity ${e}: rider ${commander} holds the commander's slot of its trade ship ${vehicle}`);
    }
    for (const [good, line] of world.tryGet(vehicle, VehicleStock)?.lines ?? []) {
      if (line.reserved !== line.current) {
        out.push(
          `entity ${e}: trade ship ${vehicle} books ${line.reserved} of good ${good}, ${line.current} aboard`,
        );
      }
    }
  }
  return out;
};

export const CORE_INVARIANTS: readonly Invariant[] = [
  stockNonNegative,
  needsInRange,
  buildingSane,
  preyHoldWithinEngagement,
  personhoodMatchesTribe,
  heroMatchesProfession,
  monsterMatchesSpecies,
  stageAndSexFolded,
  seatMembershipOfPeople,
  splitHalvesPaired,
  atomicStandsStill,
  vehicleRoutesOwned,
  haulingCartsLinked,
  tradeShipsLinked,
  cachesCoherent,
  playerPlacementRulesValid,
];

/** Run a set of invariants; returns all violations across them. */
export function checkInvariants(
  world: World,
  content: ContentSet,
  invariants: readonly Invariant[] = CORE_INVARIANTS,
): string[] {
  return invariants.flatMap((inv) => inv(world, content));
}
