import { SIEGE_BOUNDS } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  assertNode,
  assertSlug,
  assertWithin,
  type Bounds,
  type ModuleNode,
  SECONDS_PER_MINUTE,
} from './module.js';
import { type Siege, type SiegeEdit, type SiegeField, type SiegePart, siegeEdit, siegeOf } from './siege.js';

/** What a number of the siege counts. */
type SiegeUnit = 'men' | 'seconds' | 'percent' | 'hexes' | 'nodes';
/** A content name of the siege: a building, a tribe or a vehicle by its slug. */
export type SiegeName = 'keepHouseType' | 'tribe' | 'shipType' | 'cartType';
/** A point of the siege. */
export type SiegePlace = 'keepPoint' | 'porterPoint';
export type SiegeNumber = Exclude<SiegeField, SiegeName | SiegePlace>;

/** Where a value of the siege lies: read undefined while its part is off. */
interface Lens<Value> {
  read(siege: Siege): Value | undefined;
  write(siege: Siege, value: Value): Siege;
}

interface NumberLens extends Lens<number>, Bounds {
  readonly unit: SiegeUnit;
}

const {
  spawnMen,
  guardMen,
  crew,
  mapPoint,
  seconds,
  interval,
  pulseSeconds,
  repeatSeconds,
  percent,
  minEndPct,
  revealNodes,
  slug: longestSlug,
} = SIEGE_BOUNDS;

/** Part `part` of `siege`; throws while it is off, where the form offers none of its fields. */
function partOf<P extends SiegePart>(siege: Siege, part: P): NonNullable<Siege[P]> {
  const value = siege[part];
  if (value === undefined) throw new Error(`rules: the siege's ${part} are off`);
  return value;
}

const guard = (siege: Siege, change: Partial<Siege['guard']>): Siege => ({
  ...siege,
  guard: { ...siege.guard, ...change },
});
const refill = (siege: Siege, change: Partial<Siege['guard']['refill']>): Siege =>
  guard(siege, { refill: { ...siege.guard.refill, ...change } });
const attacks = (siege: Siege, change: Partial<Siege['attacks']>): Siege => ({
  ...siege,
  attacks: { ...siege.attacks, ...change },
});
const stronghold = (siege: Siege, change: Partial<Siege['stronghold']>): Siege => ({
  ...siege,
  stronghold: { ...siege.stronghold, ...change },
});
const landings = (siege: Siege, change: Partial<NonNullable<Siege['landings']>>): Siege => ({
  ...siege,
  landings: { ...partOf(siege, 'landings'), ...change },
});
const porters = (siege: Siege, change: Partial<NonNullable<Siege['porters']>>): Siege => ({
  ...siege,
  porters: { ...partOf(siege, 'porters'), ...change },
});

const NUMBERS: Readonly<Record<SiegeNumber, NumberLens>> = {
  keepRange: {
    unit: 'hexes',
    min: 0,
    max: mapPoint,
    read: (siege) => siege.stronghold.range,
    write: (siege, range) => stronghold(siege, { range }),
  },
  repeatEvery: {
    unit: 'seconds',
    min: repeatSeconds,
    max: seconds,
    read: (siege) => siege.attacks.repeat.everySeconds,
    write: (siege, everySeconds) => attacks(siege, { repeat: { ...siege.attacks.repeat, everySeconds } }),
  },
  endDeadPct: {
    unit: 'percent',
    min: minEndPct,
    max: percent,
    read: (siege) => siege.attacks.endDeadPct,
    write: (siege, endDeadPct) => attacks(siege, { endDeadPct }),
  },
  endAfter: {
    unit: 'seconds',
    min: interval,
    max: seconds,
    read: (siege) => siege.attacks.endAfterSeconds,
    write: (siege, endAfterSeconds) => attacks(siege, { endAfterSeconds }),
  },
  guardBase: {
    unit: 'men',
    min: 0,
    max: guardMen,
    read: (siege) => siege.guard.base,
    write: (siege, base) => guard(siege, { base }),
  },
  guardStep: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.perSeatStep,
    write: (siege, perSeatStep) => guard(siege, { perSeatStep }),
  },
  guardStepTime: {
    unit: 'seconds',
    min: interval,
    max: seconds,
    read: (siege) => siege.guard.stepSeconds,
    write: (siege, stepSeconds) => guard(siege, { stepSeconds }),
  },
  guardMax: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.perSeatMax,
    write: (siege, perSeatMax) => guard(siege, { perSeatMax }),
  },
  refillEvery: {
    unit: 'seconds',
    min: pulseSeconds,
    max: seconds,
    read: (siege) => siege.guard.refill.everySeconds,
    write: (siege, everySeconds) => refill(siege, { everySeconds }),
  },
  refillBase: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.refill.basePeople,
    write: (siege, basePeople) => refill(siege, { basePeople }),
  },
  refillStep: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.refill.stepPeople,
    write: (siege, stepPeople) => refill(siege, { stepPeople }),
  },
  refillStepTime: {
    unit: 'seconds',
    min: interval,
    max: seconds,
    read: (siege) => siege.guard.refill.stepSeconds,
    write: (siege, stepSeconds) => refill(siege, { stepSeconds }),
  },
  refillMax: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.refill.maxPeople,
    write: (siege, maxPeople) => refill(siege, { maxPeople }),
  },
  peoplePerShip: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.landings?.peoplePerShip,
    write: (siege, peoplePerShip) => landings(siege, { peoplePerShip }),
  },
  revealRange: {
    unit: 'nodes',
    min: 0,
    max: revealNodes,
    read: (siege) => siege.landings?.revealNodes,
    write: (siege, revealNodes) => landings(siege, { revealNodes }),
  },
  catapultTime: {
    unit: 'seconds',
    min: interval,
    max: seconds,
    read: (siege) => siege.catapults?.respawnSeconds,
    write: (siege, respawnSeconds) => ({
      ...siege,
      catapults: { ...partOf(siege, 'catapults'), respawnSeconds },
    }),
  },
  builders: {
    unit: 'men',
    min: 0,
    max: crew,
    read: (siege) => siege.builders?.count,
    write: (siege, count) => ({ ...siege, builders: { ...partOf(siege, 'builders'), count } }),
  },
  porterCount: {
    unit: 'men',
    min: 0,
    max: crew,
    read: (siege) => siege.porters?.count,
    write: (siege, count) => porters(siege, { count }),
  },
  porterRange: {
    unit: 'nodes',
    min: 0,
    max: mapPoint,
    read: (siege) => siege.porters?.rangeNodes,
    write: (siege, rangeNodes) => porters(siege, { rangeNodes }),
  },
};

const NAMES: Readonly<Record<SiegeName, Lens<string>>> = {
  keepHouseType: {
    read: (siege) => siege.stronghold.houseType,
    write: (siege, houseType) => stronghold(siege, { houseType }),
  },
  tribe: { read: (siege) => siege.tribe, write: (siege, tribe) => ({ ...siege, tribe }) },
  shipType: {
    read: (siege) => siege.landings?.vehicleType,
    write: (siege, vehicleType) => landings(siege, { vehicleType }),
  },
  cartType: {
    read: (siege) => siege.porters?.vehicleType,
    write: (siege, vehicleType) => porters(siege, { vehicleType }),
  },
};

const PLACES: Readonly<Record<SiegePlace, Lens<ModuleNode>>> = {
  keepPoint: {
    read: (siege) => siege.stronghold.at,
    write: (siege, { hx, hy }) => stronghold(siege, { at: { hx, hy } }),
  },
  porterPoint: {
    read: (siege) => siege.porters?.at,
    write: (siege, { hx, hy }) => porters(siege, { at: { hx, hy } }),
  },
};

/** What number `field` counts. */
export function siegeUnit(field: SiegeNumber): SiegeUnit {
  return NUMBERS[field].unit;
}

/** The bounds of number `field` of `siege`: the module schema's, and a refill that starts at most at
 *  its own max. */
export function siegeBounds(siege: Siege, field: SiegeNumber): Bounds {
  const { min, max } = NUMBERS[field];
  const { basePeople, maxPeople } = siege.guard.refill;
  if (field === 'refillBase') return { min, max: Math.min(max, maxPeople) };
  if (field === 'refillMax') return { min: Math.max(min, basePeople), max };
  return { min, max };
}

/** Number `field` of the siege, undefined while its part is off. */
export function siegeNumber(siege: Siege, field: SiegeNumber): number | undefined {
  return NUMBERS[field].read(siege);
}

export function siegeName(siege: Siege, field: SiegeName): string | undefined {
  return NAMES[field].read(siege);
}

export function siegePlace(siege: Siege, field: SiegePlace): ModuleNode | undefined {
  return PLACES[field].read(siege);
}

export function setSiegeNumber(script: ScriptDocument, field: SiegeNumber, value: number): SiegeEdit {
  const siege = siegeOf(script);
  assertWithin(value, siegeBounds(siege, field));
  return siegeEdit(
    script,
    value === siegeNumber(siege, field) ? siege : NUMBERS[field].write(siege, value),
    field,
  );
}

export function setSiegeName(script: ScriptDocument, field: SiegeName, slug: string): SiegeEdit {
  assertSlug(slug, longestSlug);
  const siege = siegeOf(script);
  return siegeEdit(script, slug === siegeName(siege, field) ? siege : NAMES[field].write(siege, slug), field);
}

export function setSiegePlace(script: ScriptDocument, field: SiegePlace, point: ModuleNode): SiegeEdit {
  assertNode(point, mapPoint);
  const siege = siegeOf(script);
  const old = siegePlace(siege, field);
  const same = old !== undefined && old.hx === point.hx && old.hy === point.hy;
  return siegeEdit(script, same ? siege : PLACES[field].write(siege, point), field);
}

/** The parts of a siege switched on when the form kept none for the session: small ships of 20 men
 *  each that reveal 12 nodes around them, catapults back after 10:00, 8 builders, three handcart
 *  porters whose flag at the keep reaches 40 nodes, two archers per tower; the content's siege map's
 *  values, the porters' reach and the archers smaller. Editor design values. */
const NEW_LANDINGS = { vehicleType: 'ship_small', peoplePerShip: 20, revealNodes: 12 } as const;
const NEW_CATAPULTS = { respawnSeconds: 10 * SECONDS_PER_MINUTE } as const;
const NEW_BUILDERS = { count: 8 } as const;
const NEW_PORTERS = { count: 3, vehicleType: 'handcart', rangeNodes: 40 } as const;
const NEW_TOWER_POST = { job: 'soldier_bow_short', count: 2 } as const;

/** Part `part` of a siege as it is first switched on; the porters' flag stands at the keep. */
export function blankSiegePart<P extends SiegePart>(siege: Siege, part: P): NonNullable<Siege[P]>;
export function blankSiegePart(siege: Siege, part: SiegePart): NonNullable<Siege[SiegePart]> {
  switch (part) {
    case 'landings':
      return { ...NEW_LANDINGS };
    case 'catapults':
      return { ...NEW_CATAPULTS };
    case 'builders':
      return { ...NEW_BUILDERS };
    case 'porters':
      return {
        count: NEW_PORTERS.count,
        vehicleType: NEW_PORTERS.vehicleType,
        at: siege.stronghold.at,
        rangeNodes: NEW_PORTERS.rangeNodes,
      };
    case 'towerGarrison':
      return { posts: [{ ...NEW_TOWER_POST }] };
  }
}

/** Switches part `part` on with `value`, which the form kept or {@link blankSiegePart} made, or off for
 *  null. */
export function setSiegePart<P extends SiegePart>(
  script: ScriptDocument,
  part: P,
  value: NonNullable<Siege[P]> | null,
): SiegeEdit {
  const siege = siegeOf(script);
  const step = value === null ? (`${part}Off` as const) : (`${part}On` as const);
  if ((siege[part] === undefined) === (value === null)) return siegeEdit(script, siege, step);
  const next: Siege = { ...siege };
  if (value === null) delete next[part];
  else next[part] = value;
  return siegeEdit(script, next, step);
}
