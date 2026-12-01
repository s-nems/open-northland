import { z } from 'zod';
import { MAP_PLAYER_SLOTS } from '../schema/maps/terrain/layers.js';
import { MODULE_DEFAULTS } from './defaults.js';
import { TextId } from './ids.js';

// The format's own module schemas: the game's module rows may change with the content, these change
// only with the map format's version. The bounds cap what one beat of a map may ask of the game.

/** The most men one spawn makes at once, as a mission's `CreateCreatures` caps its own. */
const MAX_SPAWN_MEN = 500;
/** The most soldiers a guard cap may ask for. */
const MAX_GUARD_MEN = 2000;
/** The most workers or tower men of one kind a module keeps up. */
const MAX_CREW = 50;
/** The largest half-cell coordinate a module point may name; the fit check holds it to the map. */
const MAX_MAP_POINT = 4096;
/** The longest time a schedule may name: a hundred hours of play. */
const MAX_SECONDS = 360_000;
/** The shortest beat a repeating pulse may have. */
const MIN_PULSE_SECONDS = 10;
/** The shortest time between two repeated attacks. */
const MIN_REPEAT_SECONDS = 60;
/** The most men one attack sends on foot, over all its targets. */
const MAX_LAUNCH_MEN = 1000;
/** The widest view around a landing ship, in half-cell nodes. */
const MAX_REVEAL_NODES = 50;
const MAX_LAUNCHES = 200;
const MAX_GEAR_STEPS = 50;
const MAX_LIST = 50;
/** The largest weight of one trade in a spawn mix, and the least. */
const MAX_JOB_WEIGHT = 100;
const MIN_JOB_WEIGHT = 1;
/** The least a tower post is manned with. */
const MIN_TOWER_POSTS = 1;
/** A share in percent, at most all of it. */
const FULL_PCT = 100;
/** The least share of an attack's men whose death ends it, in percent. */
const MIN_END_PCT = 1;
/** The shortest time between two beats of a schedule, in seconds. */
const MIN_INTERVAL = 1;
/** The longest content slug. */
const MAX_SLUG = 64;
/** A list a module cannot run without holds one entry at least. */
const MIN_ENTRIES = 1;
/** The least chance a gear grant is drawn with, in percent. */
const MIN_CHANCE_PCT = 1;
/** The most ships one attack sends against a seat. */
const MAX_SHIPS = 5;

const seconds = z.number().int().min(0).max(MAX_SECONDS);
const interval = z.number().int().min(MIN_INTERVAL).max(MAX_SECONDS);
const pulse = z.number().int().min(MIN_PULSE_SECONDS).max(MAX_SECONDS);
const seat = z
  .number()
  .int()
  .min(0)
  .max(MAP_PLAYER_SLOTS - 1);
const mapPoint = z.number().int().min(0).max(MAX_MAP_POINT);
const men = z.number().int().min(0).max(MAX_SPAWN_MEN);
const crew = z.number().int().min(0).max(MAX_CREW);
const pct = z.number().int().min(0).max(FULL_PCT);
const slug = z.string().min(1).max(MAX_SLUG);

/** The bounds of the siege's fields, for a form that offers them. */
export const SIEGE_BOUNDS = {
  spawnMen: MAX_SPAWN_MEN,
  guardMen: MAX_GUARD_MEN,
  crew: MAX_CREW,
  minTowerPosts: MIN_TOWER_POSTS,
  mapPoint: MAX_MAP_POINT,
  seconds: MAX_SECONDS,
  interval: MIN_INTERVAL,
  pulseSeconds: MIN_PULSE_SECONDS,
  repeatSeconds: MIN_REPEAT_SECONDS,
  percent: FULL_PCT,
  minEndPct: MIN_END_PCT,
  launchMen: MAX_LAUNCH_MEN,
  revealNodes: MAX_REVEAL_NODES,
  launches: MAX_LAUNCHES,
  list: MAX_LIST,
  minEntries: MIN_ENTRIES,
  seats: MAP_PLAYER_SLOTS,
  jobWeight: MAX_JOB_WEIGHT,
  minJobWeight: MIN_JOB_WEIGHT,
  slug: MAX_SLUG,
  ships: MAX_SHIPS,
} as const;

/** The bounds of the gear schedule's fields, for a form that offers them. */
export const GEAR_SCHEDULE_BOUNDS = {
  seats: MAP_PLAYER_SLOTS,
  minEntries: MIN_ENTRIES,
  steps: MAX_GEAR_STEPS,
  list: MAX_LIST,
  seconds: MAX_SECONDS,
  percent: FULL_PCT,
  minChancePct: MIN_CHANCE_PCT,
  slug: MAX_SLUG,
} as const;

/** The bounds of the death drops' seats. */
export const DEATH_DROPS_BOUNDS = { seats: MAP_PLAYER_SLOTS, minEntries: MIN_ENTRIES } as const;

const ascending = (values: readonly number[]) => values.every((v, i) => i === 0 || (values[i - 1] ?? v) < v);

/** A centre-screen notice told in the map's own words: a title and an optional second line. */
const Notice = z.strictObject({ title: TextId, detail: TextId.optional() });

/** What one attack sends against each targeted seat: men on foot from the stronghold, and ships. */
const WaveSize = z.strictObject({ landMen: men, ships: z.number().int().min(0).max(MAX_SHIPS) });

/**
 * A siege: a stronghold seat that keeps its garrison growing and sends a fresh attack against every
 * occupied player seat on a fixed schedule. Times count from match start. Its fields mean what the
 * game's siege module reads (`MapSiege` in `packages/data/src/map-modules/schema.ts`); only a converted
 * original holds one.
 */
const Siege = z
  .strictObject({
    stronghold: z.strictObject({
      seat,
      building: slug,
      x: mapPoint,
      y: mapPoint,
      range: z.number().int().min(0).max(MAX_MAP_POINT),
    }),
    tribe: slug,
    jobMix: z
      .array(z.strictObject({ job: slug, weight: z.number().int().min(MIN_JOB_WEIGHT).max(MAX_JOB_WEIGHT) }))
      .min(MIN_ENTRIES)
      .max(MAX_LIST),
    attacks: z.strictObject({
      launches: z
        .array(WaveSize.extend({ atSeconds: seconds, notice: Notice.optional() }))
        .min(MIN_ENTRIES)
        .max(MAX_LAUNCHES),
      repeat: z.strictObject({
        everySeconds: z.number().int().min(MIN_REPEAT_SECONDS).max(MAX_SECONDS),
        waves: z.array(WaveSize).min(MIN_ENTRIES).max(MAX_LIST),
      }),
      endDeadPct: pct.min(MIN_END_PCT),
      endAfterSeconds: interval,
      targets: z
        .array(
          z.strictObject({
            seat,
            raider: seat,
            x: mapPoint,
            y: mapPoint,
            landings: z
              .array(z.strictObject({ spawnX: mapPoint, spawnY: mapPoint, x: mapPoint, y: mapPoint }))
              .max(MAX_SHIPS)
              .default(() => []),
          }),
        )
        .min(MIN_ENTRIES)
        .max(MAP_PLAYER_SLOTS),
      notice: Notice.optional(),
    }),
    guard: z.strictObject({
      base: z.number().int().min(0).max(MAX_GUARD_MEN),
      perSeatStep: men,
      stepSeconds: interval,
      perSeatMax: men,
      refill: z.strictObject({
        everySeconds: pulse,
        baseMen: men,
        stepMen: men,
        stepSeconds: interval,
        maxMen: men,
      }),
    }),
    landings: z
      .strictObject({
        vehicle: slug,
        menPerShip: men,
        notice: Notice.optional(),
        revealNodes: z.number().int().min(0).max(MAX_REVEAL_NODES).default(MODULE_DEFAULTS.revealNodes),
      })
      .optional(),
    catapults: z.strictObject({ respawnSeconds: interval }).optional(),
    builders: z.strictObject({ count: crew }).optional(),
    porters: z
      .strictObject({
        count: crew,
        vehicle: slug,
        x: mapPoint,
        y: mapPoint,
        radius: z.number().int().min(0).max(MAX_MAP_POINT),
      })
      .optional(),
    towerGarrison: z
      .strictObject({
        slots: z
          .array(z.strictObject({ job: slug, count: crew.min(MIN_TOWER_POSTS) }))
          .min(MIN_ENTRIES)
          .max(MAX_LIST),
      })
      .optional(),
  })
  .superRefine((siege, ctx) => {
    if (!ascending(siege.attacks.launches.map((row) => row.atSeconds)))
      ctx.addIssue({ code: 'custom', path: ['attacks', 'launches'], message: 'launches must ascend' });
    const refill = siege.guard.refill;
    if (refill.baseMen > refill.maxMen)
      ctx.addIssue({ code: 'custom', path: ['guard', 'refill'], message: 'refill starts above its max' });
    const targets = siege.attacks.targets;
    const seats = new Set(targets.map((row) => row.seat));
    const raiders = targets.map((row) => row.raider);
    const problems = [
      [seats.size !== targets.length, 'a seat is targeted twice'],
      [new Set(raiders).size !== raiders.length, 'a raider seat attacks twice'],
      [raiders.includes(siege.stronghold.seat), 'the stronghold is a raider'],
      [raiders.some((raider) => seats.has(raider)), 'a raider seat is a target'],
    ] as const;
    for (const [wrong, message] of problems)
      if (wrong) ctx.addIssue({ code: 'custom', path: ['attacks', 'targets'], message });
    const waves = [...siege.attacks.launches, ...siege.attacks.repeat.waves];
    if (waves.some((wave) => wave.landMen * targets.length > MAX_LAUNCH_MEN))
      ctx.addIssue({
        code: 'custom',
        path: ['attacks'],
        message: `an attack sends more than ${MAX_LAUNCH_MEN} men on foot`,
      });
  });

/** One piece of a gear step: each soldier draws `chancePct` for one of `goods`, then
 *  `extraChancePct` for a different one more. */
const GearGrant = z.strictObject({
  goods: z.array(slug).min(MIN_ENTRIES).max(MAX_LIST),
  chancePct: pct.min(MIN_CHANCE_PCT).default(MODULE_DEFAULTS.chancePct),
  extraChancePct: pct.default(MODULE_DEFAULTS.extraChancePct),
});

/** At `atSeconds` every soldier of the schedule's seats gets the step's grants and weapon upgrades,
 *  and so does every soldier they create later. */
const GearStep = z
  .strictObject({
    atSeconds: seconds,
    notice: Notice.optional(),
    grants: z
      .array(GearGrant)
      .max(MAX_LIST)
      .default(() => []),
    weaponUpgrades: z
      .array(z.strictObject({ from: slug, to: slug }))
      .max(MAX_LIST)
      .default(() => []),
  })
  .refine((step) => step.grants.length + step.weaponUpgrades.length > 0, 'a gear step gives nothing');

/** Gear handed out over time: the seats whose soldiers get it, and the steps, ascending. */
const GearSchedule = z
  .strictObject({
    seats: z.array(seat).min(MIN_ENTRIES).max(MAP_PLAYER_SLOTS),
    steps: z.array(GearStep).min(MIN_ENTRIES).max(MAX_GEAR_STEPS),
  })
  .refine((schedule) => ascending(schedule.steps.map((row) => row.atSeconds)), 'gear steps must ascend');

/** A fallen character of one of `withheldSeats` drops nothing: what it wore and carried stays. */
const DeathDrops = z.strictObject({ withheldSeats: z.array(seat).min(MIN_ENTRIES).max(MAP_PLAYER_SLOTS) });

/** The mechanics a map adds to its script; an absent one changes nothing. */
export const Modules = z.strictObject({
  siege: Siege.optional(),
  gearSchedule: GearSchedule.optional(),
  deathDrops: DeathDrops.optional(),
});
export type Modules = z.infer<typeof Modules>;
