import {
  FULL_PCT,
  MAP_PLAYER_SLOTS,
  MAX_CREW,
  MAX_GEAR_STEPS,
  MAX_GUARD_MEN,
  MAX_JOB_WEIGHT,
  MAX_LAUNCH_MEN,
  MAX_LAUNCHES,
  MAX_MODULE_LIST as MAX_LIST,
  MAX_MAP_POINT,
  MAX_NAME_CHARS,
  MAX_REVEAL_NODES,
  MAX_SCHEDULE_SECONDS as MAX_SECONDS,
  MAX_SHIPS,
  MAX_SPAWN_MEN,
  MIN_CHANCE_PCT,
  MIN_END_PCT,
  MIN_ENTRIES,
  MIN_INTERVAL,
  MIN_JOB_WEIGHT,
  MIN_PULSE_SECONDS,
  MIN_REPEAT_SECONDS,
  MIN_TOWER_POSTS,
} from '@open-northland/data';
import { z } from 'zod';
import { boundedSetOf } from '../canonical.js';
import { MODULE_DEFAULTS } from '../defaults.js';
import { TextId } from '../ids.js';

// The format's own module schemas: the game's module rows may change with the content, these change
// only with the map format's version. Their bounds are `packages/data/src/map-modules/limits.ts`.

const seconds = z.number().int().min(0).max(MAX_SECONDS);
const interval = z.number().int().min(MIN_INTERVAL).max(MAX_SECONDS);
const pulse = z.number().int().min(MIN_PULSE_SECONDS).max(MAX_SECONDS);
const seat = z
  .number()
  .int()
  .min(0)
  .max(MAP_PLAYER_SLOTS - 1);
/** Some of the map's seats, ascending. */
const seatSet = boundedSetOf(seat, MIN_ENTRIES, MAP_PLAYER_SLOTS, (member) => member);
/** A half-cell node of the map. */
const node = z.strictObject({
  hx: z.number().int().min(0).max(MAX_MAP_POINT),
  hy: z.number().int().min(0).max(MAX_MAP_POINT),
});
const people = z.number().int().min(0).max(MAX_SPAWN_MEN);
const crew = z.number().int().min(0).max(MAX_CREW);
const pct = z.number().int().min(0).max(FULL_PCT);
const slug = z.string().min(1).max(MAX_NAME_CHARS);

const ascending = (values: readonly number[]) => values.every((v, i) => i === 0 || (values[i - 1] ?? v) < v);

/** A center-screen notice told in the map's own words: a title and an optional second line. */
const Notice = z.strictObject({ title: TextId, description: TextId.optional() });

/** An optional list is left out when empty, so equal content keeps one form. */
const someOf = <Item extends z.ZodType>(item: Item, max: number) => z.array(item).min(1).max(max).optional();

/** What one attack sends against each targeted seat: people on foot from the stronghold, and ships. */
const WaveSize = z.strictObject({ landPeople: people, ships: z.number().int().min(0).max(MAX_SHIPS) });

/**
 * A siege: a stronghold seat that keeps its garrison growing and sends a fresh attack against every
 * occupied player seat on a fixed schedule. Times count from match start. Its fields mean what the
 * game's siege module reads (`MapSiege` in `packages/data/src/map-modules/schema.ts`), named as the
 * rest of the script names them; only a converted original holds one.
 */
const Siege = z
  .strictObject({
    /** The keep is a finished building of `houseType` within `range` hexes of `at`. */
    stronghold: z.strictObject({
      seat,
      houseType: slug,
      at: node,
      range: z.number().int().min(0).max(MAX_MAP_POINT),
    }),
    /** The people the siege's soldiers are of. */
    tribe: slug,
    /** The share of each soldier among those the siege makes, by the weapon good he fights with; one
     *  without a weapon is unarmed. */
    soldierMix: z
      .array(
        z.strictObject({
          weapon: slug.optional(),
          weight: z.number().int().min(MIN_JOB_WEIGHT).max(MAX_JOB_WEIGHT),
        }),
      )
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
            /** Where the raiders march. */
            at: node,
            /** Where each ship appears (`spawn`) and puts its people ashore (`at`). */
            landings: someOf(z.strictObject({ spawn: node, at: node }), MAX_SHIPS),
          }),
        )
        .min(MIN_ENTRIES)
        .max(MAP_PLAYER_SLOTS),
      notice: Notice.optional(),
    }),
    guard: z.strictObject({
      base: z.number().int().min(0).max(MAX_GUARD_MEN),
      perSeatStep: people,
      stepSeconds: interval,
      perSeatMax: people,
      refill: z.strictObject({
        everySeconds: pulse,
        basePeople: people,
        stepPeople: people,
        stepSeconds: interval,
        maxPeople: people,
      }),
    }),
    landings: z
      .strictObject({
        vehicleType: slug,
        peoplePerShip: people,
        notice: Notice.optional(),
        revealNodes: z.number().int().min(0).max(MAX_REVEAL_NODES).default(MODULE_DEFAULTS.revealNodes),
      })
      .optional(),
    catapults: z.strictObject({ respawnSeconds: interval }).optional(),
    builders: z.strictObject({ count: crew }).optional(),
    porters: z
      .strictObject({
        count: crew,
        vehicleType: slug,
        /** Their flag, whose work area reaches `rangeNodes` nodes, counted along the lattice's rows
         *  and columns. */
        at: node,
        rangeNodes: z.number().int().min(0).max(MAX_MAP_POINT),
      })
      .optional(),
    towerGarrison: z
      .strictObject({
        posts: z
          .array(z.strictObject({ weapon: slug.optional(), count: crew.min(MIN_TOWER_POSTS) }))
          .min(MIN_ENTRIES)
          .max(MAX_LIST),
      })
      .optional(),
  })
  .superRefine((siege, ctx) => {
    if (!ascending(siege.attacks.launches.map((row) => row.atSeconds)))
      ctx.addIssue({ code: 'custom', path: ['attacks', 'launches'], message: 'launches must ascend' });
    const refill = siege.guard.refill;
    if (refill.basePeople > refill.maxPeople)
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
    if (waves.some((wave) => wave.landPeople * targets.length > MAX_LAUNCH_MEN))
      ctx.addIssue({
        code: 'custom',
        path: ['attacks'],
        message: `an attack sends more than ${MAX_LAUNCH_MEN} people on foot`,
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
    grants: someOf(GearGrant, MAX_LIST),
    weaponUpgrades: someOf(z.strictObject({ from: slug, to: slug }), MAX_LIST),
  })
  .refine(
    (step) => step.grants !== undefined || step.weaponUpgrades !== undefined,
    'a gear step gives nothing',
  );

/** Gear handed out over time: the seats whose soldiers get it, and the steps, ascending. */
const GearSchedule = z
  .strictObject({
    seats: seatSet,
    steps: z.array(GearStep).min(MIN_ENTRIES).max(MAX_GEAR_STEPS),
  })
  .refine((schedule) => ascending(schedule.steps.map((row) => row.atSeconds)), 'gear steps must ascend');

/** A fallen character of one of `withheldSeats` drops nothing: what it wore and carried stays. */
const DeathDrops = z.strictObject({ withheldSeats: seatSet });

/** The mechanics a map adds to its script; an absent one changes nothing. */
export const Modules = z.strictObject({
  siege: Siege.optional(),
  gearSchedule: GearSchedule.optional(),
  deathDrops: DeathDrops.optional(),
});
export type Modules = z.infer<typeof Modules>;
