import {
  FULL_PCT,
  MAP_PLAYER_SLOTS,
  MAX_CREW,
  MAX_GEAR_STEPS,
  MAX_GUARD_MEN,
  MAX_JOB_WEIGHT,
  MAX_LAUNCH_MEN,
  MAX_LAUNCHES,
  MAX_MAP_POINT,
  MAX_MODULE_LIST,
  MAX_NAME_CHARS,
  MAX_REVEAL_NODES,
  MAX_SCHEDULE_SECONDS,
  MAX_SHIPS,
  MAX_SPAWN_MEN,
  MapModules,
  MIN_CHANCE_PCT,
  MIN_END_PCT,
  MIN_INTERVAL,
  MIN_JOB_WEIGHT,
  MIN_PULSE_SECONDS,
  MIN_REPEAT_SECONDS,
  MIN_TOWER_POSTS,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { lowerModules } from '../../src/lower/modules.js';
import type { LoweringNames } from '../../src/lower/names.js';
import { Modules } from '../../src/modules/schema.js';

const LAST_SEAT = MAP_PLAYER_SLOTS - 1;
/** The most targets one siege can have: each holds a seat and a raider of its own, beside the
 *  stronghold's. */
const SEATS_PER_TARGET = 2;
const MOST_TARGETS = Math.floor((MAP_PLAYER_SLOTS - 1) / SEATS_PER_TARGET);
const SLUG = 'x'.repeat(MAX_NAME_CHARS);
const NOTICE = { title: 't1', description: 't2' };
const FAR = { hx: MAX_MAP_POINT, hy: MAX_MAP_POINT };
const ORIGIN = { hx: 0, hy: 0 };
const times = (count: number, last: number) =>
  Array.from({ length: count }, (_, at) => last - count + 1 + at);
const many = <Item>(count: number, item: (at: number) => Item) =>
  Array.from({ length: count }, (_, at) => item(at));

/** Every module with each field at the largest value the format takes. */
const LARGEST = {
  siege: {
    stronghold: { seat: 0, houseType: SLUG, at: FAR, range: MAX_MAP_POINT },
    tribe: SLUG,
    soldierMix: many(MAX_MODULE_LIST, () => ({ weapon: SLUG, weight: MAX_JOB_WEIGHT })),
    attacks: {
      launches: times(MAX_LAUNCHES, MAX_SCHEDULE_SECONDS).map((atSeconds) => ({
        landPeople: Math.floor(MAX_LAUNCH_MEN / MOST_TARGETS),
        ships: MAX_SHIPS,
        atSeconds,
        notice: NOTICE,
      })),
      repeat: {
        everySeconds: MAX_SCHEDULE_SECONDS,
        waves: many(MAX_MODULE_LIST, () => ({
          landPeople: Math.floor(MAX_LAUNCH_MEN / MOST_TARGETS),
          ships: MAX_SHIPS,
        })),
      },
      endDeadPct: FULL_PCT,
      endAfterSeconds: MAX_SCHEDULE_SECONDS,
      targets: many(MOST_TARGETS, (at) => ({
        seat: 1 + at,
        raider: 1 + MOST_TARGETS + at,
        at: FAR,
        landings: many(MAX_SHIPS, () => ({ spawn: FAR, at: FAR })),
      })),
      notice: NOTICE,
    },
    guard: {
      base: MAX_GUARD_MEN,
      perSeatStep: MAX_SPAWN_MEN,
      stepSeconds: MAX_SCHEDULE_SECONDS,
      perSeatMax: MAX_SPAWN_MEN,
      refill: {
        everySeconds: MAX_SCHEDULE_SECONDS,
        basePeople: MAX_SPAWN_MEN,
        stepPeople: MAX_SPAWN_MEN,
        stepSeconds: MAX_SCHEDULE_SECONDS,
        maxPeople: MAX_SPAWN_MEN,
      },
    },
    landings: {
      vehicleType: SLUG,
      peoplePerShip: MAX_SPAWN_MEN,
      notice: NOTICE,
      revealNodes: MAX_REVEAL_NODES,
    },
    catapults: { respawnSeconds: MAX_SCHEDULE_SECONDS },
    builders: { count: MAX_CREW },
    porters: { count: MAX_CREW, vehicleType: SLUG, at: FAR, rangeNodes: MAX_MAP_POINT },
    towerGarrison: { posts: many(MAX_MODULE_LIST, () => ({ weapon: SLUG, count: MAX_CREW })) },
  },
  gearSchedule: {
    seats: many(MAP_PLAYER_SLOTS, (seat) => seat),
    steps: times(MAX_GEAR_STEPS, MAX_SCHEDULE_SECONDS).map((atSeconds) => ({
      atSeconds,
      notice: NOTICE,
      grants: many(MAX_MODULE_LIST, () => ({
        goods: many(MAX_MODULE_LIST, () => SLUG),
        chancePct: FULL_PCT,
        extraChancePct: FULL_PCT,
      })),
      weaponUpgrades: many(MAX_MODULE_LIST, () => ({ from: SLUG, to: SLUG })),
    })),
  },
  deathDrops: { withheldSeats: many(MAP_PLAYER_SLOTS, (seat) => seat) },
};

/** Every module with each field at the least value the format takes. */
const LEAST = {
  siege: {
    stronghold: { seat: LAST_SEAT, houseType: 'k', at: ORIGIN, range: 0 },
    tribe: 't',
    soldierMix: [{ weight: MIN_JOB_WEIGHT }],
    attacks: {
      launches: [{ landPeople: 0, ships: 0, atSeconds: 0 }],
      repeat: { everySeconds: MIN_REPEAT_SECONDS, waves: [{ landPeople: 0, ships: 0 }] },
      endDeadPct: MIN_END_PCT,
      endAfterSeconds: MIN_INTERVAL,
      targets: [{ seat: 0, raider: 1, at: ORIGIN }],
    },
    guard: {
      base: 0,
      perSeatStep: 0,
      stepSeconds: MIN_INTERVAL,
      perSeatMax: 0,
      refill: {
        everySeconds: MIN_PULSE_SECONDS,
        basePeople: 0,
        stepPeople: 0,
        stepSeconds: MIN_INTERVAL,
        maxPeople: 0,
      },
    },
    landings: { vehicleType: 'v', peoplePerShip: 0 },
    catapults: { respawnSeconds: MIN_INTERVAL },
    builders: { count: 0 },
    porters: { count: 0, vehicleType: 'v', at: ORIGIN, rangeNodes: 0 },
    towerGarrison: { posts: [{ count: MIN_TOWER_POSTS }] },
  },
  gearSchedule: {
    seats: [0],
    steps: [{ atSeconds: 0, grants: [{ goods: ['g'], chancePct: MIN_CHANCE_PCT, extraChancePct: 0 }] }],
  },
  deathDrops: { withheldSeats: [0] },
};

/** A pack whose every people fights a weapon as the soldier of the weapon's name. */
const NAMES: Pick<LoweringNames, 'figure'> = {
  figure: (figure) => {
    if ('species' in figure || figure.tribe === undefined) throw new Error('a siege names its people');
    return { tribe: figure.tribe, job: figure.weapon ?? 'soldier' };
  },
};

describe("the format's modules", () => {
  it.each([
    ['largest', LARGEST],
    ['least', LEAST],
  ])("lower at their %s values to rows the game's module schema takes", (_, modules) => {
    const lowered = lowerModules(Modules.parse(modules), NAMES);
    const read = MapModules.safeParse(lowered);
    expect(read.error?.issues ?? []).toEqual([]);
  });

  it("lower every field under the name the game's rows give it, an absent list as an empty one", () => {
    const siege = {
      stronghold: { seat: 3, houseType: 'keep', at: { hx: 10, hy: 11 }, range: 4 },
      tribe: 'viking',
      soldierMix: [{ weight: 2 }, { weapon: 'bow', weight: 1 }],
      attacks: {
        launches: [{ landPeople: 6, ships: 1, atSeconds: 600, notice: NOTICE }],
        repeat: { everySeconds: 900, waves: [{ landPeople: 7, ships: 2 }] },
        endDeadPct: 60,
        endAfterSeconds: 300,
        targets: [
          { seat: 0, raider: 1, at: { hx: 20, hy: 21 } },
          {
            seat: 2,
            raider: 4,
            at: { hx: 30, hy: 31 },
            landings: [{ spawn: { hx: 1, hy: 2 }, at: { hx: 3, hy: 4 } }],
          },
        ],
      },
      guard: {
        base: 10,
        perSeatStep: 2,
        stepSeconds: 300,
        perSeatMax: 20,
        refill: { everySeconds: 60, basePeople: 2, stepPeople: 1, stepSeconds: 300, maxPeople: 6 },
      },
      landings: { vehicleType: 'skiff', peoplePerShip: 6, revealNodes: 9 },
      porters: { count: 2, vehicleType: 'cart', at: { hx: 5, hy: 6 }, rangeNodes: 12 },
      towerGarrison: { posts: [{ weapon: 'bow', count: 2 }] },
    };
    const gearSchedule = {
      seats: [3],
      steps: [
        { atSeconds: 60, grants: [{ goods: ['axe'] }] },
        { atSeconds: 90, weaponUpgrades: [{ from: 'axe', to: 'sword' }] },
      ],
    };
    expect(lowerModules(Modules.parse({ siege, gearSchedule }), NAMES)).toEqual({
      siege: {
        version: 1,
        stronghold: { seat: 3, building: 'keep', x: 10, y: 11, range: 4 },
        tribe: 'viking',
        jobMix: [
          { job: 'soldier', weight: 2 },
          { job: 'bow', weight: 1 },
        ],
        attacks: {
          launches: [{ landMen: 6, ships: 1, atSeconds: 600, notice: { title: 1, detail: 2 } }],
          repeat: { everySeconds: 900, waves: [{ landMen: 7, ships: 2 }] },
          endDeadPct: 60,
          endAfterSeconds: 300,
          targets: [
            { seat: 0, raider: 1, x: 20, y: 21, landings: [] },
            { seat: 2, raider: 4, x: 30, y: 31, landings: [{ spawnX: 1, spawnY: 2, x: 3, y: 4 }] },
          ],
        },
        guard: {
          base: 10,
          perSeatStep: 2,
          stepSeconds: 300,
          perSeatMax: 20,
          refill: { everySeconds: 60, baseMen: 2, stepMen: 1, stepSeconds: 300, maxMen: 6 },
        },
        landings: { vehicle: 'skiff', menPerShip: 6, revealNodes: 9 },
        porters: { count: 2, vehicle: 'cart', x: 5, y: 6, radius: 12 },
        towerGarrison: { slots: [{ job: 'bow', count: 2 }] },
      },
      gearSchedule: {
        version: 1,
        seats: [3],
        steps: [
          {
            atSeconds: 60,
            grants: [{ goods: ['axe'], chancePct: 100, extraChancePct: 0 }],
            weaponUpgrades: [],
          },
          { atSeconds: 90, grants: [], weaponUpgrades: [{ from: 'axe', to: 'sword' }] },
        ],
      },
    });
  });
});
