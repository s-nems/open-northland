import {
  type DeathRecord,
  deathRecords,
  enemyBuildingsRazedByType,
  enemySoldiersKilledByKit,
  type PeopleByKind,
  type PlayerCombatView,
  playerCombatLedger,
  soldierKitOf,
} from '../components/index.js';
import type { World } from '../ecs/world.js';

/** One dead person of a {@link playerDeathLog}, his kit read as the goods it names. */
export interface DeathLogEntry extends Omit<DeathRecord, 'kit'> {
  readonly weaponGood?: number;
  readonly armorGood?: number;
}

/**
 * `player`'s dead from `fromTick` on, oldest first, as detached records: the newest few hundred, the
 * ledger keeping the totals ({@link playerCombat} `deaths`). A vacated post is an entry with a
 * `workplace` whose building is still alive: entity ids are never reused.
 */
export function playerDeathLog(world: World, player: number, fromTick = 0): DeathLogEntry[] {
  const entries: DeathLogEntry[] = [];
  for (const record of deathRecords(world, player)) {
    if (record.tick < fromTick) continue;
    const { kit, name, at, ...rest } = record;
    const goods = kit === undefined ? undefined : soldierKitOf(kit);
    entries.push({
      ...rest,
      ...(name !== undefined ? { name: { ...name } } : {}),
      ...(at !== undefined ? { at: { ...at } } : {}),
      ...(goods?.weaponGood !== undefined ? { weaponGood: goods.weaponGood } : {}),
      ...(goods?.armorGood !== undefined ? { armorGood: goods.armorGood } : {}),
    });
  }
  return entries;
}

/** An enemy player's soldiers killed holding one kit, a slot's good undefined while empty. */
export interface KilledKit {
  readonly weaponGood: number | undefined;
  readonly armorGood: number | undefined;
  readonly killed: number;
}

/** One player's war with the sums a score reads, detached from the live ledger. */
export interface PlayerCombatSummary extends PlayerCombatView {
  readonly player: number;
  /** An enemy player's soldiers killed by kit, every player summed; the unowned's, heroes, monsters and
   *  civilians apart. */
  readonly enemySoldiersKilled: readonly KilledKit[];
  /** Building type -> an enemy player's standing buildings razed, every player summed. */
  readonly enemyBuildingsRazed: ReadonlyMap<number, number>;
}

function copyPeople(people: PlayerCombatView['losses']): PeopleByKind {
  return {
    civilian: new Map(people.civilian),
    soldier: new Map(people.soldier),
    hero: new Map(people.hero),
    monster: new Map(people.monster),
  };
}

/** `player`'s war: kills, losses, razings and deaths by cause, headless for a bench script and the HUD. */
export function playerCombat(world: World, player: number): PlayerCombatSummary {
  const war = playerCombatLedger(world, player);
  return {
    player,
    kills: new Map([...war.kills].map(([owner, people]) => [owner, copyPeople(people)])),
    friendlyKills: new Map([...war.friendlyKills].map(([owner, people]) => [owner, copyPeople(people)])),
    losses: copyPeople(war.losses),
    lossesByKiller: new Map(war.lossesByKiller),
    buildingsRazed: new Map([...war.buildingsRazed].map(([owner, types]) => [owner, new Map(types)])),
    buildingsLost: new Map(war.buildingsLost),
    soldiersTrained: war.soldiersTrained,
    deaths: { ...war.deaths },
    enemySoldiersKilled: [...enemySoldiersKilledByKit(war)].map(([kit, killed]) => ({
      ...soldierKitOf(kit),
      killed,
    })),
    enemyBuildingsRazed: enemyBuildingsRazedByType(war),
  };
}
