import { MAP_SIEGE_BOUNDS } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  type Siege,
  type SiegeEdit,
  type SiegeField,
  type SiegePart,
  type SiegePoint,
  siegeEdit,
  siegeOf,
} from './siege.js';

/** What a number of the siege counts. */
export type SiegeUnit = 'men' | 'seconds' | 'percent' | 'hexes';
/** A content name of the siege: a building, a tribe or a vehicle by its slug. */
export type SiegeName = 'keepBuilding' | 'tribe' | 'shipType' | 'cartType';
/** A point of the siege. */
export type SiegePlace = 'keepPoint' | 'porterPoint';
export type SiegeNumber = Exclude<SiegeField, SiegeName | SiegePlace>;

/** The least and the most a number may hold. */
export interface Bounds {
  readonly min: number;
  readonly max: number;
}

/** Where a value of the siege lies: read undefined while its part is off. */
interface Lens<Value> {
  read(siege: Siege): Value | undefined;
  write(siege: Siege, value: Value): Siege;
}

interface NumberLens extends Lens<number>, Bounds {
  readonly unit: SiegeUnit;
}

const { spawnMen, guardMen, crew, mapPoint, seconds, pulseSeconds, repeatSeconds, revealNodes } =
  MAP_SIEGE_BOUNDS;
/** The shortest step or wait the schema takes: a second. */
const SHORTEST = 1;
const PERCENT = 100;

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
    min: 1,
    max: PERCENT,
    read: (siege) => siege.attacks.endDeadPct,
    write: (siege, endDeadPct) => attacks(siege, { endDeadPct }),
  },
  endAfter: {
    unit: 'seconds',
    min: SHORTEST,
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
    min: SHORTEST,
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
    read: (siege) => siege.guard.refill.baseMen,
    write: (siege, baseMen) => refill(siege, { baseMen }),
  },
  refillStep: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.refill.stepMen,
    write: (siege, stepMen) => refill(siege, { stepMen }),
  },
  refillStepTime: {
    unit: 'seconds',
    min: SHORTEST,
    max: seconds,
    read: (siege) => siege.guard.refill.stepSeconds,
    write: (siege, stepSeconds) => refill(siege, { stepSeconds }),
  },
  refillMax: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.guard.refill.maxMen,
    write: (siege, maxMen) => refill(siege, { maxMen }),
  },
  menPerShip: {
    unit: 'men',
    min: 0,
    max: spawnMen,
    read: (siege) => siege.landings?.menPerShip,
    write: (siege, menPerShip) => landings(siege, { menPerShip }),
  },
  revealRange: {
    unit: 'hexes',
    min: 0,
    max: revealNodes,
    read: (siege) => siege.landings?.revealNodes,
    write: (siege, revealNodes) => landings(siege, { revealNodes }),
  },
  catapultTime: {
    unit: 'seconds',
    min: SHORTEST,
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
  porterRadius: {
    unit: 'hexes',
    min: 0,
    max: mapPoint,
    read: (siege) => siege.porters?.radius,
    write: (siege, radius) => porters(siege, { radius }),
  },
};

const NAMES: Readonly<Record<SiegeName, Lens<string>>> = {
  keepBuilding: {
    read: (siege) => siege.stronghold.building,
    write: (siege, building) => stronghold(siege, { building }),
  },
  tribe: { read: (siege) => siege.tribe, write: (siege, tribe) => ({ ...siege, tribe }) },
  shipType: {
    read: (siege) => siege.landings?.vehicle,
    write: (siege, vehicle) => landings(siege, { vehicle }),
  },
  cartType: {
    read: (siege) => siege.porters?.vehicle,
    write: (siege, vehicle) => porters(siege, { vehicle }),
  },
};

const PLACES: Readonly<Record<SiegePlace, Lens<SiegePoint>>> = {
  keepPoint: {
    read: (siege) => ({ x: siege.stronghold.x, y: siege.stronghold.y }),
    write: (siege, { x, y }) => stronghold(siege, { x, y }),
  },
  porterPoint: {
    read: (siege) => (siege.porters === undefined ? undefined : { x: siege.porters.x, y: siege.porters.y }),
    write: (siege, { x, y }) => porters(siege, { x, y }),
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
  const { baseMen, maxMen } = siege.guard.refill;
  if (field === 'refillBase') return { min, max: Math.min(max, maxMen) };
  if (field === 'refillMax') return { min: Math.max(min, baseMen), max };
  return { min, max };
}

/** Number `field` of the siege, undefined while its part is off. */
export function siegeNumber(siege: Siege, field: SiegeNumber): number | undefined {
  return NUMBERS[field].read(siege);
}

export function siegeName(siege: Siege, field: SiegeName): string | undefined {
  return NAMES[field].read(siege);
}

export function siegePlace(siege: Siege, field: SiegePlace): SiegePoint | undefined {
  return PLACES[field].read(siege);
}

/** Throws for a value outside `bounds`, which the form never offers. */
export function assertWithin(value: number, { min, max }: Bounds): void {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`rules: ${value} lies outside ${min}..${max}`);
}

/** A point the module schema takes; the form keeps it on the map. */
export function assertPoint({ x, y }: SiegePoint): void {
  assertWithin(x, { min: 0, max: mapPoint });
  assertWithin(y, { min: 0, max: mapPoint });
}

/** The slug length the module schema takes. */
const LONGEST_SLUG = 64;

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
  if (slug === '' || slug.length > LONGEST_SLUG) throw new RangeError(`rules: no content name ${slug}`);
  const siege = siegeOf(script);
  return siegeEdit(script, slug === siegeName(siege, field) ? siege : NAMES[field].write(siege, slug), field);
}

export function setSiegePlace(script: ScriptDocument, field: SiegePlace, point: SiegePoint): SiegeEdit {
  assertPoint(point);
  const siege = siegeOf(script);
  const old = siegePlace(siege, field);
  const same = old !== undefined && old.x === point.x && old.y === point.y;
  return siegeEdit(script, same ? siege : PLACES[field].write(siege, point), field);
}

const MINUTE = 60;

/** The parts of a siege switched on when the form kept none for the session: small ships of 20 men
 *  each that reveal 12 hexes around them, catapults back after 10:00, 8 builders, three handcart
 *  porters whose flag at the keep reaches 40 hexes, two archers per tower; the content's siege map's
 *  values, the porters' reach and the archers smaller. Editor design values. */
const NEW_LANDINGS = { vehicle: 'ship_small', menPerShip: 20, revealNodes: 12 } as const;
const NEW_CATAPULTS = { respawnSeconds: 10 * MINUTE } as const;
const NEW_BUILDERS = { count: 8 } as const;
const NEW_PORTERS = { count: 3, vehicle: 'handcart', radius: 40 } as const;
const NEW_TOWER_SLOT = { job: 'soldier_bow_short', count: 2 } as const;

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
      return { ...NEW_PORTERS, x: siege.stronghold.x, y: siege.stronghold.y };
    case 'towerGarrison':
      return { slots: [{ ...NEW_TOWER_SLOT }] };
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
