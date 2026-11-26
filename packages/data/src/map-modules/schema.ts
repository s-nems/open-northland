import { z } from 'zod';
import { MAP_PLAYER_SLOTS } from '../schema/maps/terrain/layers.js';

// The bounds below are ours: they cap what one beat of a map from anywhere may ask of the simulation.
// They do not cap how many men a long match gathers; attackers that outlive their attack stay.

/** The most men one spawn makes at once, as a mission's `CreateCreatures` caps its own. */
const MAX_SPAWN_MEN = 500;
/** The most soldiers a guard cap may ask for. */
const MAX_GUARD_MEN = 2000;
/** The most workers or tower men of one kind a module keeps up. */
const MAX_CREW = 50;
/** The player seats a map has. */
const MAX_SEATS = MAP_PLAYER_SLOTS;
/** The largest half-cell coordinate a map point may name; the fit check holds it to the map's own size. */
const MAX_MAP_POINT = 4096;
const MAX_HITPOINTS = 1_000_000;
/** The longest time a schedule may name: a hundred hours of play. */
const MAX_SECONDS = 360_000;
/** The shortest beat a repeating pulse may have, so a pulse never runs every few ticks. */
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
/** A share of men in percent, at most all of them. */
const FULL_PCT = 100;
/** The least share of an attack's men whose death ends it, in percent. */
const MIN_END_PCT = 1;
/** The shortest time between two beats of a schedule, in seconds. */
const MIN_INTERVAL = 1;
/** The longest content slug. */
const MAX_SLUG = 64;
/** A list a module cannot run without holds one entry at least. */
const MIN_ENTRIES = 1;
/** The least chance a gear grant is drawn with, in percent; a grant never drawn would give nothing. */
const MIN_CHANCE_PCT = 1;
/** The least a placed hero lives with. */
const MIN_HITPOINTS = 1;

const seconds = z.number().int().min(0).max(MAX_SECONDS);
const interval = z.number().int().min(MIN_INTERVAL).max(MAX_SECONDS);
const pulse = z.number().int().min(MIN_PULSE_SECONDS).max(MAX_SECONDS);
const seat = z
  .number()
  .int()
  .min(0)
  .max(MAX_SEATS - 1);
/** A half-cell node of the map, as the map's own AI rows name points. */
const mapPoint = z.number().int().min(0).max(MAX_MAP_POINT);
const men = z.number().int().min(0).max(MAX_SPAWN_MEN);
const crew = z.number().int().min(0).max(MAX_CREW);
const pct = z.number().int().min(0).max(FULL_PCT);
/** A content slug: a job, tribe, building, good or vehicle by its name in the game's data. */
const slug = z.string().min(1).max(MAX_SLUG);
/** An id in the map's own string table. */
const stringId = z.number().int().nonnegative();
/** The contract revision of one module; a game reads exactly the revision it was built for. */
const revision = <N extends number>(n: N) => z.literal(n);

/** One trade of a spawn mix and its share; the mix splits a spawn by weight, larger remainders first. */
export const MapJobShare = z.strictObject({
  job: slug,
  weight: z.number().int().min(MIN_JOB_WEIGHT).max(MAX_JOB_WEIGHT),
});
export type MapJobShare = z.infer<typeof MapJobShare>;

/** The most ships one attack sends against a seat, each from its own landing points. */
export const MAP_SIEGE_MAX_SHIPS = 5;

/** The bounds of the siege's fields as the schemas here hold them, for a form that offers them. */
export const MAP_SIEGE_BOUNDS = {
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
  seats: MAX_SEATS,
  jobWeight: MAX_JOB_WEIGHT,
  minJobWeight: MIN_JOB_WEIGHT,
  slug: MAX_SLUG,
  ships: MAP_SIEGE_MAX_SHIPS,
} as const;

/** What one attack sends against each targeted seat: men on foot from the stronghold, and ships, each
 *  sailing from the next of the seat's landing points. */
export const MapSiegeWaveSize = z.strictObject({
  landMen: men,
  ships: z.number().int().min(0).max(MAP_SIEGE_MAX_SHIPS),
});
export type MapSiegeWaveSize = z.infer<typeof MapSiegeWaveSize>;

/** Where a seat's sea landing comes from and where it puts its men ashore: a sea node the ship
 *  appears on, and the shore node it docks at and lands them on. */
const MapSiegeLandingPoints = z.strictObject({
  spawnX: mapPoint,
  spawnY: mapPoint,
  x: mapPoint,
  y: mapPoint,
});

/** A targeted player seat, the raider seat that attacks it and the point its men march on: the
 *  seat's headquarters, which the attack holds to while it stands. A wave's ships take its landings in
 *  order, so the first ones are the seat's usual coast and the later ones spread the attack. */
const MapSiegeTarget = z.strictObject({
  seat,
  raider: seat,
  x: mapPoint,
  y: mapPoint,
  landings: z.array(MapSiegeLandingPoints).max(MAP_SIEGE_MAX_SHIPS).default([]),
});
export type MapSiegeTarget = z.infer<typeof MapSiegeTarget>;

/** The guard's refill pulse: every `everySeconds` (the first one interval in) `baseMen` plus `stepMen`
 *  for each completed `stepSeconds` of game time, at most `maxMen`. */
const MapSiegeRefill = z.strictObject({
  everySeconds: pulse,
  baseMen: men,
  stepMen: men,
  stepSeconds: interval,
  maxMen: men,
});

/** One trade a tower is manned with and how many of it, at most the tower's own posts for it. */
const MapSiegeTowerSlot = z.strictObject({ job: slug, count: crew.min(MIN_TOWER_POSTS) });

const ascending = (values: readonly number[]) => values.every((v, i) => i === 0 || (values[i - 1] ?? v) < v);

/** One piece of a gear step: each soldier draws `chancePct` for it, then one of `goods` at random, and
 *  then `extraChancePct` for one more, a different one of `goods`; the good's own equip category names
 *  the slot, a misc good the first free one. */
const MapGearGrant = z.strictObject({
  goods: z.array(slug).min(MIN_ENTRIES).max(MAX_LIST),
  chancePct: pct.min(MIN_CHANCE_PCT).default(FULL_PCT),
  extraChancePct: pct.default(0),
});

/** A soldier whose weapon is the good `from` takes up `to` instead, and with it the trade that weapon
 *  arms, as a soldier equipping it at a store does. */
const MapWeaponUpgrade = z.strictObject({ from: slug, to: slug });

/** The drawn sizes a hero may take, in percent: past them his art would crowd or vanish among the others. */
const HERO_SCALE_MIN_PCT = 50;
const HERO_SCALE_MAX_PCT = 200;

/** The bounds of the gear schedule's fields as the schemas here hold them, for a form that offers them. */
export const MAP_GEAR_SCHEDULE_BOUNDS = {
  seats: MAX_SEATS,
  minEntries: MIN_ENTRIES,
  steps: MAX_GEAR_STEPS,
  list: MAX_LIST,
  seconds: MAX_SECONDS,
  percent: FULL_PCT,
  minChancePct: MIN_CHANCE_PCT,
  slug: MAX_SLUG,
} as const;

/** The bounds of the placed heroes' fields as the schemas here hold them, for a form that offers them. */
export const MAP_HEROES_BOUNDS = {
  placed: MAX_LIST,
  minEntries: MIN_ENTRIES,
  equipment: MAX_LIST,
  minHitpoints: MIN_HITPOINTS,
  hitpoints: MAX_HITPOINTS,
  minScalePct: HERO_SCALE_MIN_PCT,
  maxScalePct: HERO_SCALE_MAX_PCT,
  /** The drawn size of a hero without one of his own. */
  fullScalePct: FULL_PCT,
  mapPoint: MAX_MAP_POINT,
  slug: MAX_SLUG,
} as const;

/** The bounds of the death drops' seats as the schema here holds them. */
export const MAP_DEATH_DROPS_BOUNDS = { seats: MAX_SEATS, minEntries: MIN_ENTRIES } as const;

/** How one set of module schemas names the map's texts, and what every module carries. */
interface ModuleForms<
  Text extends z.ZodType,
  HeroName extends z.core.$ZodLooseShape,
  Carried extends z.core.$ZodLooseShape,
> {
  /** A reference to one of the map's texts. */
  readonly text: Text;
  /** The field a placed hero is named by. */
  readonly heroName: HeroName;
  /** The fields every module carries before its own. */
  readonly carried: Carried;
}

/** The module schemas of both the IR and the map format, which differ only in `forms`; a change here
 *  changes both. */
export function mapModuleSchemas<
  Text extends z.ZodType,
  HeroName extends z.core.$ZodLooseShape,
  Carried extends z.core.$ZodLooseShape,
>(forms: ModuleForms<Text, HeroName, Carried>) {
  const { text, heroName, carried } = forms;
  /** A centre-screen notice told in the map's own words: a title and an optional second line. */
  const notice = z.strictObject({ title: text, detail: text.optional() });
  // No carried field shares a name with a module's own, so a module's value holds its own fields.
  const own = <Fields extends z.core.$ZodLooseShape>(value: unknown) =>
    value as z.output<z.ZodObject<Fields>>;

  /**
   * A siege: a stronghold seat that keeps its garrison growing and sends a fresh attack from its
   * stronghold against every occupied player seat on a fixed schedule. Times count from match start.
   * One stronghold, and one raider seat per targeted seat, is the shape this revision knows.
   */
  const siegeFields = {
    /** The stronghold seat, its keep building (kind and the range of the point it stands on) and where
     *  its men spawn. Nothing spawns once no finished keep stands there. */
    stronghold: z.strictObject({
      seat,
      building: slug,
      x: mapPoint,
      y: mapPoint,
      range: z.number().int().min(0).max(MAX_MAP_POINT),
    }),
    /** The tribe the spawned men belong to. */
    tribe: slug,
    jobMix: z.array(MapJobShare).min(MIN_ENTRIES).max(MAX_LIST),
    attacks: z.strictObject({
      /** The scheduled launches, ascending; a launch's `notice` replaces the attack notice for it. */
      launches: z
        .array(MapSiegeWaveSize.extend({ atSeconds: seconds, notice: notice.optional() }))
        .min(MIN_ENTRIES)
        .max(MAX_LAUNCHES),
      /** After the last launch, one more every `everySeconds`, cycling through `waves`. */
      repeat: z.strictObject({
        everySeconds: z.number().int().min(MIN_REPEAT_SECONDS).max(MAX_SECONDS),
        waves: z.array(MapSiegeWaveSize).min(MIN_ENTRIES).max(MAX_LIST),
      }),
      /** An attack ends once this share of the men it sent (land and sea) is dead, or `endAfterSeconds`
       *  after its launch, whichever comes first. Survivors fight on, outside the attack. */
      endDeadPct: pct.min(MIN_END_PCT),
      endAfterSeconds: interval,
      targets: z.array(MapSiegeTarget).min(MIN_ENTRIES).max(MAX_SEATS),
      /** The notice shown when an attack sets out; absent, none. */
      notice: notice.optional(),
    }),
    /** The stronghold's own guard: a soldier cap of `base` plus, per occupied target seat,
     *  `perSeatStep` for each completed `stepSeconds`, at most `perSeatMax`; filled by the refill beats. */
    guard: z.strictObject({
      base: z.number().int().min(0).max(MAX_GUARD_MEN),
      perSeatStep: men,
      stepSeconds: interval,
      perSeatMax: men,
      refill: MapSiegeRefill,
    }),
    /** The sea landings a wave with ships brings: each ship of `vehicle` carries `menPerShip`, at most
     *  its seats, commander's included. `notice` is shown when the ships set out. Every targeted seat not
     *  counted out sees `revealNodes` around each ship under way, 0 for none. */
    landings: z
      .strictObject({
        vehicle: slug,
        menPerShip: men,
        notice: notice.optional(),
        revealNodes: z.number().int().min(0).max(MAX_REVEAL_NODES).default(0),
      })
      .optional(),
    /** The stronghold seat's catapults standing at the first turn come back at their spot this long
     *  after one is lost, one per guard refill beat, while the keep stands. */
    catapults: z.strictObject({ respawnSeconds: interval }).optional(),
    /** The stronghold seat's builders kept at `count`, the missing ones made at the keep on each guard
     *  refill beat while the stronghold holds; the seat's map-AI town pass sends them to its sites. */
    builders: z.strictObject({ count: crew }).optional(),
    /** The stronghold seat's porters: up to `count` carriers posted at its storehouse nearest the keep,
     *  each pulling a `vehicle` hauling cart and holding a flag at (`x`, `y`) whose area reaches `radius`
     *  half-cell nodes (Manhattan, as any flag's work area), so they carry the goods lying there into the
     *  store. Made at the keep, cart and post included, on each guard refill beat while the stronghold
     *  holds; a porter whose cart is gone gets a new one. */
    porters: z
      .strictObject({
        count: crew,
        vehicle: slug,
        x: mapPoint,
        y: mapPoint,
        radius: z.number().int().min(0).max(MAX_MAP_POINT),
      })
      .optional(),
    /** The stronghold seat's towers, each of its finished buildings with a post for a slot's trade,
     *  manned with `slots`, each capped at the building's posts for it. The missing men are made at the
     *  keep and posted on each guard refill beat while the stronghold holds, so a lost man is replaced
     *  and a tower raised again is manned again. The seat's map-AI posting keeps them on the wall, gear
     *  steps leave their weapons, and they stand outside the guard's count. */
    towerGarrison: z
      .strictObject({ slots: z.array(MapSiegeTowerSlot).min(MIN_ENTRIES).max(MAX_LIST) })
      .optional(),
  };
  const siege = z.strictObject({ ...carried, ...siegeFields }).superRefine((value, ctx) => {
    const siege = own<typeof siegeFields>(value);
    if (!ascending(siege.attacks.launches.map((row) => row.atSeconds)))
      ctx.addIssue({ code: 'custom', path: ['attacks', 'launches'], message: 'launches must ascend' });
    const refill = siege.guard.refill;
    if (refill.baseMen > refill.maxMen)
      ctx.addIssue({ code: 'custom', path: ['guard', 'refill'], message: 'refill starts above its max' });
    const targets = siege.attacks.targets;
    const seats = new Set(targets.map((row) => row.seat));
    if (seats.size !== targets.length)
      ctx.addIssue({ code: 'custom', path: ['attacks', 'targets'], message: 'a seat is targeted twice' });
    const raiders = targets.map((row) => row.raider);
    if (new Set(raiders).size !== raiders.length)
      ctx.addIssue({
        code: 'custom',
        path: ['attacks', 'targets'],
        message: 'a raider seat attacks twice',
      });
    if (raiders.includes(siege.stronghold.seat))
      ctx.addIssue({ code: 'custom', path: ['attacks', 'targets'], message: 'the stronghold is a raider' });
    if (raiders.some((raider) => seats.has(raider)))
      ctx.addIssue({ code: 'custom', path: ['attacks', 'targets'], message: 'a raider seat is a target' });
    const waves = [...siege.attacks.launches, ...siege.attacks.repeat.waves];
    if (waves.some((wave) => wave.landMen * targets.length > MAX_LAUNCH_MEN))
      ctx.addIssue({
        code: 'custom',
        path: ['attacks'],
        message: `an attack sends more than ${MAX_LAUNCH_MEN} men on foot`,
      });
  });

  /** At `atSeconds` every soldier of the schedule's seats gets the step's grants and weapon upgrades,
   *  and so does every soldier they create later. */
  const gearStep = z
    .strictObject({
      atSeconds: seconds,
      notice: notice.optional(),
      grants: z.array(MapGearGrant).max(MAX_LIST).default([]),
      weaponUpgrades: z.array(MapWeaponUpgrade).max(MAX_LIST).default([]),
    })
    .refine((step) => step.grants.length + step.weaponUpgrades.length > 0, 'a gear step gives nothing');

  /** Gear handed out over time: the seats whose soldiers get it, and the steps, ascending. A placed hero
   *  keeps what he was placed with. */
  const gearFields = {
    seats: z.array(seat).min(MIN_ENTRIES).max(MAX_SEATS),
    steps: z.array(gearStep).min(MIN_ENTRIES).max(MAX_GEAR_STEPS),
  };
  const gearSchedule = z
    .strictObject({ ...carried, ...gearFields })
    .refine(
      (value) => ascending(own<typeof gearFields>(value).steps.map((row) => row.atSeconds)),
      'gear steps must ascend',
    );

  /** A defender placed at match start: a soldier of `job` and `tribe` for `seat` at the node nearest
   *  (`x`, `y`) free of buildings, with `hitpoints` and `equipment` (each good's equip category names its
   *  slot). He holds his ground there, outside every scripted task. `heroName` names him from the map's
   *  texts. */
  const hero = z.strictObject({
    seat,
    job: slug,
    tribe: slug,
    x: mapPoint,
    y: mapPoint,
    hitpoints: z.number().int().min(MIN_HITPOINTS).max(MAX_HITPOINTS),
    equipment: z.array(slug).max(MAX_LIST).default([]),
    ...heroName,
    /** Marked the way a map marks its heroes: the owner-coloured hero glow, and needs that never fall. */
    hero: z.boolean().default(false),
    /** How large he draws, in percent of his look's size, about his feet; absent draws him at full size. */
    scalePct: z.number().int().min(HERO_SCALE_MIN_PCT).max(HERO_SCALE_MAX_PCT).optional(),
  });

  /** The defenders placed once, at match start. None comes back. */
  const heroes = z.strictObject({ ...carried, placed: z.array(hero).min(MIN_ENTRIES).max(MAX_LIST) });

  /** A fallen character of one of `withheldSeats` drops nothing: everything it wore and carried stays
   *  with its bones. */
  const deathDrops = z.strictObject({
    ...carried,
    withheldSeats: z.array(seat).min(MIN_ENTRIES).max(MAX_SEATS),
  });

  /** At match start every soldier of a seat the computer player runs becomes a civilian, so the seat
   *  builds up with them; human, idle and map-scripted seats keep theirs. */
  const demobilizedStart = z.strictObject(carried);

  /**
   * The rules a map adds to its script: mechanics the engine offers and the map configures. Each module
   * stands alone; an absent one changes nothing.
   */
  const modules = z.strictObject({
    siege: siege.optional(),
    gearSchedule: gearSchedule.optional(),
    heroes: heroes.optional(),
    deathDrops: deathDrops.optional(),
    demobilizedStart: demobilizedStart.optional(),
  });

  return { notice, siege, gearSchedule, hero, heroes, deathDrops, demobilizedStart, modules };
}

/** The contract revision of every module of this build. */
export const MAP_MODULE_REVISION = 1;

/** The modules as the IR holds them: each carries its own revision, and texts are string ids. */
const IR_MODULES = mapModuleSchemas({
  text: stringId,
  heroName: { nameStringId: stringId.optional() },
  carried: { version: revision(MAP_MODULE_REVISION) },
});

export const MapNotice = IR_MODULES.notice;
export type MapNotice = z.infer<typeof MapNotice>;
export const MapSiege = IR_MODULES.siege;
export type MapSiege = z.infer<typeof MapSiege>;
export const MapGearSchedule = IR_MODULES.gearSchedule;
export type MapGearSchedule = z.infer<typeof MapGearSchedule>;
export const MapHero = IR_MODULES.hero;
export type MapHero = z.infer<typeof MapHero>;
export const MapHeroes = IR_MODULES.heroes;
export type MapHeroes = z.infer<typeof MapHeroes>;
export const MapDeathDrops = IR_MODULES.deathDrops;
export type MapDeathDrops = z.infer<typeof MapDeathDrops>;
export const MapDemobilizedStart = IR_MODULES.demobilizedStart;
export type MapDemobilizedStart = z.infer<typeof MapDemobilizedStart>;
export const MapModules = IR_MODULES.modules;
export type MapModules = z.infer<typeof MapModules>;
export type MapModulesInput = z.input<typeof MapModules>;
