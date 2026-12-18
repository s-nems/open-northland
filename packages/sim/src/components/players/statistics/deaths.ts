import type { PersonStage } from '@open-northland/data';
import { type DeepReadonly, defineComponent, type Entity, type World } from '../../../ecs/world.js';

/** Why a person died: struck down, starved, drowned with a ship that went down at sea, or anything else (a
 *  script's damage, a debug kill). */
export const DEATH_CAUSES = ['combat', 'starvation', 'drowned', 'other'] as const;

export type DeathCause = (typeof DEATH_CAUSES)[number];

/** What a person is in the statistics' eyes. A monster that fights is a monster here, never a soldier. */
export type PersonKind = 'civilian' | 'soldier' | 'hero' | 'monster';

/**
 * One dead person of a player as he was the moment he died. Entity ids are never reused, so a reader tells
 * whether the workplace still stands by `world.isAlive(workplace)` and the `Building` it holds; an upgrade
 * keeps the entity under another building type, so compare the type only to name what was lost.
 */
export interface DeathRecord {
  readonly tick: number;
  readonly settler: Entity;
  readonly tribe: number;
  /** His personal name (`NameIdentity`); absent for a people without a name pool. */
  readonly name?: { readonly pool: string; readonly name: string };
  readonly female?: true;
  /** The stage of life of one not yet grown. */
  readonly stage?: PersonStage;
  /** His profession (`Settler.jobType`). */
  readonly jobType: number | null;
  readonly kind: Exclude<PersonKind, 'monster'>;
  /** The `soldierKitKey` of the weapon and armor he held; absent while he held neither. */
  readonly kit?: number;
  /** The building he worked at, and its type then. */
  readonly workplace?: Entity;
  readonly workplaceType?: number;
  readonly cause: DeathCause;
  /** The half-cell node he fell at; absent for one who died off the map, aboard a ship. */
  readonly at?: { readonly hx: number; readonly hy: number };
  /** The owner of the unit whose blow killed him, `UNOWNED_KEY` for wildlife or a neutral one, or of
   *  the one that sank his ship; absent for a death no one dealt. */
  readonly killer?: number;
}

/**
 * Records a page holds. A death rewrites its player's newest page alone, and the sync digest folds a
 * written component whole, so the page bounds what a death costs a multiplayer tick.
 */
export const DEATH_LOG_PAGE_RECORDS = 25;
/**
 * Pages a player's log holds at most; a death that needs one more drops the oldest. So a log keeps the
 * newest 376 to 400 deaths: more than a player re-staffs or reads back after a heavy two-hour war, while
 * a record's 200 bytes of save keep eight full logs near 600 KB. The combat ledger keeps the totals past
 * the drop.
 */
export const DEATH_LOG_PAGES = 16;

/** A run of one player's death records, oldest first; ascending entity id is oldest first too. */
const DeathLogPages = defineComponent<{ player: number; records: DeathRecord[] }>('DeathLogPage', 'players', {
  simOnly: true,
});

/** Ascending ids of `player`'s pages. */
function pagesOf(world: World, player: number): Entity[] {
  return world.canonicalQuery(DeathLogPages).filter((e) => world.get(e, DeathLogPages).player === player);
}

/** Append `record`, minted by the caller, to `player`'s log, dropping its oldest page past the cap. */
export function appendDeathRecord(world: World, player: number, record: DeathRecord): void {
  const pages = pagesOf(world, player);
  const newest = pages.at(-1);
  if (newest !== undefined && world.get(newest, DeathLogPages).records.length < DEATH_LOG_PAGE_RECORDS) {
    world.mut(newest, DeathLogPages).records.push(record);
    return;
  }
  world.add(world.create(), DeathLogPages, { player, records: [record] });
  const oldest = pages[0];
  if (pages.length >= DEATH_LOG_PAGES && oldest !== undefined) world.destroy(oldest);
}

/** `player`'s death records kept, oldest first. */
export function deathRecords(world: World, player: number): DeepReadonly<DeathRecord>[] {
  return pagesOf(world, player).flatMap((e) => world.get(e, DeathLogPages).records);
}
