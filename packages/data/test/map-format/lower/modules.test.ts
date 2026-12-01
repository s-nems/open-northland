import { describe, expect, it } from 'vitest';
import { lowerModules } from '../../../src/map-format/lower/modules.js';
import {
  FULL_PCT,
  MAX_CREW,
  MAX_GEAR_STEPS,
  MAX_GUARD_MEN,
  MAX_JOB_WEIGHT,
  MAX_LAUNCH_MEN,
  MAX_LAUNCHES,
  MAX_MAP_POINT,
  MAX_MODULE_LIST,
  MAX_MODULE_SLUG,
  MAX_REVEAL_NODES,
  MAX_SCHEDULE_SECONDS,
  MAX_SHIPS,
  MAX_SPAWN_MEN,
  MIN_CHANCE_PCT,
  MIN_END_PCT,
  MIN_INTERVAL,
  MIN_JOB_WEIGHT,
  MIN_PULSE_SECONDS,
  MIN_REPEAT_SECONDS,
  MIN_TOWER_POSTS,
} from '../../../src/map-format/module-limits.js';
import { Modules } from '../../../src/map-format/modules.js';
import { MapModules } from '../../../src/map-modules/schema.js';
import { MAP_PLAYER_SLOTS } from '../../../src/schema/maps/terrain/layers.js';

const LAST_SEAT = MAP_PLAYER_SLOTS - 1;
/** The most targets one siege can have: each holds a seat and a raider of its own, beside the
 *  stronghold's. */
const SEATS_PER_TARGET = 2;
const MOST_TARGETS = Math.floor((MAP_PLAYER_SLOTS - 1) / SEATS_PER_TARGET);
const SLUG = 'x'.repeat(MAX_MODULE_SLUG);
const NOTICE = { title: 't1', detail: 't2' };
const times = (count: number, last: number) =>
  Array.from({ length: count }, (_, at) => last - count + 1 + at);
const many = <Item>(count: number, item: (at: number) => Item) =>
  Array.from({ length: count }, (_, at) => item(at));

/** Every module with each field at the largest value the format takes. */
const LARGEST = {
  siege: {
    stronghold: { seat: 0, building: SLUG, x: MAX_MAP_POINT, y: MAX_MAP_POINT, range: MAX_MAP_POINT },
    tribe: SLUG,
    jobMix: many(MAX_MODULE_LIST, () => ({ job: SLUG, weight: MAX_JOB_WEIGHT })),
    attacks: {
      launches: times(MAX_LAUNCHES, MAX_SCHEDULE_SECONDS).map((atSeconds) => ({
        landMen: Math.floor(MAX_LAUNCH_MEN / MOST_TARGETS),
        ships: MAX_SHIPS,
        atSeconds,
        notice: NOTICE,
      })),
      repeat: {
        everySeconds: MAX_SCHEDULE_SECONDS,
        waves: many(MAX_MODULE_LIST, () => ({
          landMen: Math.floor(MAX_LAUNCH_MEN / MOST_TARGETS),
          ships: MAX_SHIPS,
        })),
      },
      endDeadPct: FULL_PCT,
      endAfterSeconds: MAX_SCHEDULE_SECONDS,
      targets: many(MOST_TARGETS, (at) => ({
        seat: 1 + at,
        raider: 1 + MOST_TARGETS + at,
        x: MAX_MAP_POINT,
        y: MAX_MAP_POINT,
        landings: many(MAX_SHIPS, () => ({
          spawnX: MAX_MAP_POINT,
          spawnY: MAX_MAP_POINT,
          x: MAX_MAP_POINT,
          y: MAX_MAP_POINT,
        })),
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
        baseMen: MAX_SPAWN_MEN,
        stepMen: MAX_SPAWN_MEN,
        stepSeconds: MAX_SCHEDULE_SECONDS,
        maxMen: MAX_SPAWN_MEN,
      },
    },
    landings: { vehicle: SLUG, menPerShip: MAX_SPAWN_MEN, notice: NOTICE, revealNodes: MAX_REVEAL_NODES },
    catapults: { respawnSeconds: MAX_SCHEDULE_SECONDS },
    builders: { count: MAX_CREW },
    porters: { count: MAX_CREW, vehicle: SLUG, x: MAX_MAP_POINT, y: MAX_MAP_POINT, radius: MAX_MAP_POINT },
    towerGarrison: { slots: many(MAX_MODULE_LIST, () => ({ job: SLUG, count: MAX_CREW })) },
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
    stronghold: { seat: LAST_SEAT, building: 'k', x: 0, y: 0, range: 0 },
    tribe: 't',
    jobMix: [{ job: 'j', weight: MIN_JOB_WEIGHT }],
    attacks: {
      launches: [{ landMen: 0, ships: 0, atSeconds: 0 }],
      repeat: { everySeconds: MIN_REPEAT_SECONDS, waves: [{ landMen: 0, ships: 0 }] },
      endDeadPct: MIN_END_PCT,
      endAfterSeconds: MIN_INTERVAL,
      targets: [{ seat: 0, raider: 1, x: 0, y: 0 }],
    },
    guard: {
      base: 0,
      perSeatStep: 0,
      stepSeconds: MIN_INTERVAL,
      perSeatMax: 0,
      refill: {
        everySeconds: MIN_PULSE_SECONDS,
        baseMen: 0,
        stepMen: 0,
        stepSeconds: MIN_INTERVAL,
        maxMen: 0,
      },
    },
    landings: { vehicle: 'v', menPerShip: 0 },
    catapults: { respawnSeconds: MIN_INTERVAL },
    builders: { count: 0 },
    porters: { count: 0, vehicle: 'v', x: 0, y: 0, radius: 0 },
    towerGarrison: { slots: [{ job: 'j', count: MIN_TOWER_POSTS }] },
  },
  gearSchedule: {
    seats: [0],
    steps: [{ atSeconds: 0, grants: [{ goods: ['g'], chancePct: MIN_CHANCE_PCT, extraChancePct: 0 }] }],
  },
  deathDrops: { withheldSeats: [0] },
};

describe("the format's modules", () => {
  it.each([
    ['largest', LARGEST],
    ['least', LEAST],
  ])("lower at their %s values to rows the game's module schema takes", (_, modules) => {
    const lowered = lowerModules(Modules.parse(modules));
    const read = MapModules.safeParse(lowered);
    expect(read.error?.issues ?? []).toEqual([]);
  });
});
