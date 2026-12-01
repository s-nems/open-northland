import { MAP_PLAYER_SLOTS } from '../schema/maps/terrain/layers.js';

// The bounds a map's modules and plans keep: what one beat of a map may ask of the game. The format
// owns them and the game's module rows read the same ones, so a map the format takes lowers to rows
// the game takes. They do not cap how many men a long match gathers.

/** The longest time a schedule or a plan may name, in seconds: a hundred hours of play. */
export const MAX_SCHEDULE_SECONDS = 360_000;
/** The most men one spawn makes at once, as a mission's `CreateCreatures` caps its own. */
export const MAX_SPAWN_MEN = 500;
/** The most soldiers a guard cap may ask for. */
export const MAX_GUARD_MEN = 2000;
/** The most workers or tower men of one kind a module keeps up. */
export const MAX_CREW = 50;
/** The largest half-cell coordinate a module point may name; the fit check holds it to the map. */
export const MAX_MAP_POINT = 4096;
/** The shortest beat a repeating pulse may have, so a pulse never runs every few ticks. */
export const MIN_PULSE_SECONDS = 10;
/** The shortest time between two repeated attacks. */
export const MIN_REPEAT_SECONDS = 60;
/** The most men one attack sends on foot, over all its targets. */
export const MAX_LAUNCH_MEN = 1000;
/** The widest view around a landing ship, in half-cell nodes. */
export const MAX_REVEAL_NODES = 50;
export const MAX_LAUNCHES = 200;
export const MAX_GEAR_STEPS = 50;
export const MAX_MODULE_LIST = 50;
/** The largest weight of one trade in a spawn mix, and the least. */
export const MAX_JOB_WEIGHT = 100;
export const MIN_JOB_WEIGHT = 1;
/** The least a tower post is manned with. */
export const MIN_TOWER_POSTS = 1;
/** A share in percent, at most all of it. */
export const FULL_PCT = 100;
/** The least share of an attack's men whose death ends it, in percent. */
export const MIN_END_PCT = 1;
/** The shortest time between two beats of a schedule, in seconds. */
export const MIN_INTERVAL = 1;
/** The most characters of a content name a map or a map folder's file holds, a module's included: a
 *  slug or an EditName. The content's longest name has 38. */
export const MAX_NAME_CHARS = 256;
/** The most digits `n` of a numbered id has, a text id's among them. */
export const ID_DIGITS = 9;
/** The largest `n` of a numbered id, so the largest string id a module's notice or a map folder's file
 *  names. */
export const MAX_ID_NUMBER = 10 ** ID_DIGITS - 1;
/** A list a module cannot run without holds one entry at least. */
export const MIN_ENTRIES = 1;
/** The least chance a gear grant is drawn with, in percent; a grant never drawn would give nothing. */
export const MIN_CHANCE_PCT = 1;
/** The most ships one attack sends against a seat, each from its own landing points. */
export const MAX_SHIPS = 5;

/** The bounds of the siege's fields, for a form that offers them. */
export const SIEGE_BOUNDS = {
  spawnMen: MAX_SPAWN_MEN,
  guardMen: MAX_GUARD_MEN,
  crew: MAX_CREW,
  minTowerPosts: MIN_TOWER_POSTS,
  mapPoint: MAX_MAP_POINT,
  seconds: MAX_SCHEDULE_SECONDS,
  interval: MIN_INTERVAL,
  pulseSeconds: MIN_PULSE_SECONDS,
  repeatSeconds: MIN_REPEAT_SECONDS,
  percent: FULL_PCT,
  minEndPct: MIN_END_PCT,
  launchMen: MAX_LAUNCH_MEN,
  revealNodes: MAX_REVEAL_NODES,
  launches: MAX_LAUNCHES,
  list: MAX_MODULE_LIST,
  minEntries: MIN_ENTRIES,
  seats: MAP_PLAYER_SLOTS,
  jobWeight: MAX_JOB_WEIGHT,
  minJobWeight: MIN_JOB_WEIGHT,
  slug: MAX_NAME_CHARS,
  ships: MAX_SHIPS,
} as const;

/** The bounds of the gear schedule's fields, for a form that offers them. */
export const GEAR_SCHEDULE_BOUNDS = {
  seats: MAP_PLAYER_SLOTS,
  minEntries: MIN_ENTRIES,
  steps: MAX_GEAR_STEPS,
  list: MAX_MODULE_LIST,
  seconds: MAX_SCHEDULE_SECONDS,
  percent: FULL_PCT,
  minChancePct: MIN_CHANCE_PCT,
  slug: MAX_NAME_CHARS,
} as const;

/** The bounds of the death drops' seats. */
export const DEATH_DROPS_BOUNDS = { seats: MAP_PLAYER_SLOTS, minEntries: MIN_ENTRIES } as const;
