import { type DeepReadonly, defineComponent, type World } from '../../../ecs/world.js';
import { hostileMaskOf, hostilePlayerMasks } from '../../rules.js';
import { isValidPlayer } from '../ownership.js';
import { DEATH_CAUSES, type DeathCause, type PersonKind } from './deaths.js';
import { ensureLedgerCarrier, ledgerCarrier } from './ledger.js';

/** The owner key of a striker or victim no player owns: wildlife, a neutral person or house. */
export const UNOWNED_KEY = -1;

/** `soldierKitKey` -> persons of one kind. */
export type KitCounts = Map<number, number>;

/** Persons by kind, then by the weapon and armor they held. */
export type PeopleByKind = Record<PersonKind, KitCounts>;

/**
 * One player's war, cumulative. Kills and razings count another owner's persons and buildings, never the
 * player's own; animals count nowhere. A kill is the blow that empties the pool, credited to the side that
 * struck it: a shot's side outlives its archer, a tower's or a catapult's shot is its owner's. Whether the
 * victim's player was an enemy is read on the tick of the blow: either side holding `enemy` toward the
 * other, the rule a fight starts by. A blow on an ally provokes that stance, a siege burst's stray one
 * does not.
 */
export interface PlayerCombat {
  /** Victim owner -> the persons this player's units killed of an enemy player, or of no player under
   *  {@link UNOWNED_KEY}. */
  kills: Map<number, PeopleByKind>;
  /** Victim owner -> the persons this player's units killed of a player neither side held an enemy:
   *  friendly fire, no war kill. */
  friendlyKills: Map<number, PeopleByKind>;
  /** This player's persons struck dead, whoever struck them. */
  losses: PeopleByKind;
  /** Striker owner -> this player's persons it struck dead. */
  lossesByKiller: Map<number, number>;
  /** Victim owner -> building type -> standing buildings this player's units razed of an enemy player,
   *  or of no player under {@link UNOWNED_KEY}. */
  buildingsRazed: Map<number, Map<number, number>>;
  /** Building type -> this player's standing buildings razed by damage; an owner's demolition is no loss. */
  buildingsLost: Map<number, number>;
  /** Settlers the barracks enlisted. Their kit is not known then: a recruit arms on his way out. */
  soldiersTrained: number;
  /** This player's people who died, monsters left out, by cause; the death log's totals. */
  deaths: Record<DeathCause, number>;
}

export type PlayerCombatView = DeepReadonly<PlayerCombat>;

/** Sim-only beside the ledger, on its carrier: a death folds this alone into the sync digest, never the
 *  goods maps the economy writes. */
const PlayerCombats = defineComponent<PlayerCombat>('PlayerCombat', 'players', { simOnly: true });

/**
 * The owner whose unit dealt the blow that emptied this entity's pool, written by that blow and read as the
 * cleanup reaps the entity at the end of the tick; the cleanup strips it from a target whose pool rose
 * again first. Sim-only: no reader outside the death counts needs it.
 */
export const FatalBlow = defineComponent<{ player: number }>('FatalBlow', 'combat', { simOnly: true });

function emptyPeople(): PeopleByKind {
  return { civilian: new Map(), soldier: new Map(), hero: new Map(), monster: new Map() };
}

function emptyCombat(): PlayerCombat {
  return {
    kills: new Map(),
    friendlyKills: new Map(),
    losses: emptyPeople(),
    lossesByKiller: new Map(),
    buildingsRazed: new Map(),
    buildingsLost: new Map(),
    soldiersTrained: 0,
    deaths: Object.fromEntries(DEATH_CAUSES.map((cause) => [cause, 0])) as Record<DeathCause, number>,
  };
}

const NO_COMBAT: PlayerCombatView = emptyCombat();

/** `player`'s war; a player nothing was counted for, or an invalid slot, reads zeroes. */
export function playerCombatLedger(world: World, player: number): PlayerCombatView {
  const carrier = ledgerCarrier(world, player);
  return (carrier === null ? undefined : world.tryGet(carrier, PlayerCombats)) ?? NO_COMBAT;
}

function writeCombat(world: World, player: number | undefined, change: (war: PlayerCombat) => void): void {
  const carrier = ensureLedgerCarrier(world, player);
  if (carrier === null) return;
  if (world.has(carrier, PlayerCombats)) {
    change(world.mut(carrier, PlayerCombats));
    return;
  }
  const created = emptyCombat();
  change(created);
  world.add(carrier, PlayerCombats, created);
}

function addOne<K>(counts: Map<K, number>, key: K): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function entryOf<K, V>(maps: Map<K, V>, key: K, make: () => V): V {
  let held = maps.get(key);
  if (held === undefined) {
    held = make();
    maps.set(key, held);
  }
  return held;
}

/** A person of `kind` holding `kit`, the `soldierKitKey` of his weapon and armor. */
export interface Casualty {
  readonly kind: PersonKind;
  readonly kit: number;
}

/** Whether `striker`'s blow on a unit of `victimOwner` is a war deed: the victim belongs to no player, or
 *  either side holds the other an enemy now. */
function warDeed(world: World, striker: number, victimOwner: number): boolean {
  if (!isValidPlayer(victimOwner)) return true;
  return (hostileMaskOf(hostilePlayerMasks(world), striker) & (1 << victimOwner)) !== 0;
}

/** Credit `killer` with one person of `victimOwner` killed; a kill of the striker's own is no kill. */
export function recordKill(
  world: World,
  killer: number,
  victimOwner: number | undefined,
  victim: Casualty,
): void {
  const owner = victimOwner ?? UNOWNED_KEY;
  if (owner === killer) return;
  const enemy = warDeed(world, killer, owner);
  writeCombat(world, killer, (war) =>
    addOne(entryOf(enemy ? war.kills : war.friendlyKills, owner, emptyPeople)[victim.kind], victim.kit),
  );
}

/** Count one of `player`'s persons struck dead by a unit of `killer`. */
export function recordCombatLoss(
  world: World,
  player: number | undefined,
  victim: Casualty,
  killer: number,
): void {
  writeCombat(world, player, (war) => {
    addOne(war.losses[victim.kind], victim.kit);
    addOne(war.lossesByKiller, killer);
  });
}

/** Count one of `player`'s people dead of `cause`. */
export function recordDeathCause(world: World, player: number | undefined, cause: DeathCause): void {
  writeCombat(world, player, (war) => {
    war.deaths[cause]++;
  });
}

/** Count one of `owner`'s standing buildings of `buildingType` razed, and credit `razer` when another
 *  player struck the last blow as a war deed. */
export function recordBuildingRazed(
  world: World,
  owner: number | undefined,
  buildingType: number,
  razer: number | undefined,
): void {
  writeCombat(world, owner, (war) => addOne(war.buildingsLost, buildingType));
  const victim = owner ?? UNOWNED_KEY;
  if (razer === undefined || razer === victim || !warDeed(world, razer, victim)) return;
  writeCombat(world, razer, (war) =>
    addOne(
      entryOf(war.buildingsRazed, victim, () => new Map()),
      buildingType,
    ),
  );
}

/** Count one settler of `player` enlisted at a barracks. */
export function recordSoldierEnlisted(world: World, player: number | undefined): void {
  writeCombat(world, player, (war) => {
    war.soldiersTrained++;
  });
}

/** Every player's counts summed, the unowned left out: an enemy's alone score. */
function summed(byOwner: ReadonlyMap<number, ReadonlyMap<number, number>>): Map<number, number> {
  const sums = new Map<number, number>();
  for (const [owner, counts] of byOwner) {
    if (owner === UNOWNED_KEY) continue;
    for (const [key, count] of counts) sums.set(key, (sums.get(key) ?? 0) + count);
  }
  return sums;
}

/** `soldierKitKey` -> an enemy player's soldiers `war` counts killed holding that kit, every player summed. */
export function enemySoldiersKilledByKit(war: PlayerCombatView): Map<number, number> {
  const byOwner = new Map<number, ReadonlyMap<number, number>>();
  for (const [owner, people] of war.kills) byOwner.set(owner, people.soldier);
  return summed(byOwner);
}

/** Building type -> an enemy player's standing buildings `war` counts razed, every player summed. */
export function enemyBuildingsRazedByType(war: PlayerCombatView): Map<number, number> {
  return summed(war.buildingsRazed);
}
