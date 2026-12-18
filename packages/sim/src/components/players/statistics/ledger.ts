import { type DeepReadonly, defineComponent, type Entity, type World } from '../../../ecs/world.js';
import { isValidPlayer } from '../ownership.js';

/**
 * What one player's war has cost and taken, the counters mission goals and map-AI conditions read.
 * A script removal never touches them: `RemoveHumans` and `RemoveAnimals` take their victims off the
 * board silently.
 */
export interface PlayerTally {
  /** Humans of this player that died, soldiers included. */
  humansDied: number;
  soldiersDied: number;
  /** Humans this player's units killed. The original counts soldiers and civilians in two counters
   *  and no goal reads them apart, so they are summed here. */
  humansKilled: number;
}

/**
 * One player's cumulative statistics. Every counter only rises and is counted where the thing happens,
 * never by a scan. Goods maps key by good type id, and settlers trained by job type id; an absent key
 * reads as zero. Goods moved between stocks, carried or handed between a player's own houses are no
 * flow; a script's gift or removal counts nowhere.
 */
export interface PlayerLedger extends PlayerTally {
  /** Children born to this player's couples. */
  settlersBorn: number;
  /** Job type -> barracks and school courses completed, by the trade the settler leaves with. */
  settlersTrained: Map<number, number>;
  /** Buildings raised from a site; an upgrade is no new building. */
  buildingsFinished: number;
  /** Units a workshop, farm, self-filling house or gatherer brought into the economy. */
  goodsProduced: Map<number, number>;
  /** Units that left the economy: eaten, spent on a recipe, a building, a drill or a tribute, burnt in
   *  a temple, slaughtered, or gear worn out or thrown away part-used. Gear a settler wears is still in
   *  the economy: an unused unit comes back off him whole. */
  goodsConsumed: Map<number, number>;
  /** Units a trade agreement or a player's posted offer paid this player at another player's house. */
  goodsTradedIn: Map<number, number>;
  /** Units this player's traders handed over to such an agreement, or its house gave in a posted offer. */
  goodsTradedOut: Map<number, number>;
  /** Units this player's people took out of another player's store, one its owner shares with them:
   *  fetched, loaded, eaten or put on there. */
  goodsSharedIn: Map<number, number>;
  /** Units leaving this player's stock that way, and units its people put into another player's store. */
  goodsSharedOut: Map<number, number>;
}

/** A counter of {@link PlayerLedger} that one event raises by one. */
export type LedgerCount = 'settlersBorn' | 'buildingsFinished';

/** The per-good flows of {@link PlayerLedger}. */
export const GOODS_FLOWS = [
  'goodsProduced',
  'goodsConsumed',
  'goodsTradedIn',
  'goodsTradedOut',
  'goodsSharedIn',
  'goodsSharedOut',
] as const;

export type GoodsFlow = (typeof GOODS_FLOWS)[number];

/** A read-only view of one player's ledger. */
export type PlayerLedgerView = DeepReadonly<PlayerLedger>;

/** At most one carrier per player, created by the player's first counted event; absent while nothing
 *  of the player has been counted. Sim-only: a running economy writes it several times a second, so a
 *  reader asks the sim for it instead of each write's snapshot delta carrying a whole copy. */
const PlayerLedgers = defineComponent<PlayerLedger & { player: number }>('PlayerLedger', 'players', {
  simOnly: true,
});

function emptyLedger(): PlayerLedger {
  return {
    humansDied: 0,
    soldiersDied: 0,
    humansKilled: 0,
    settlersBorn: 0,
    settlersTrained: new Map(),
    buildingsFinished: 0,
    goodsProduced: new Map(),
    goodsConsumed: new Map(),
    goodsTradedIn: new Map(),
    goodsTradedOut: new Map(),
    goodsSharedIn: new Map(),
    goodsSharedOut: new Map(),
  };
}

const NO_LEDGER: PlayerLedgerView = Object.freeze(emptyLedger());

/** The lowest-id carrier of `player`'s ledger, or null when nothing of the player was counted yet. */
export function ledgerCarrier(world: World, player: number): Entity | null {
  let best: Entity | null = null;
  for (const e of world.query(PlayerLedgers)) {
    if (world.get(e, PlayerLedgers).player !== player) continue;
    if (best === null || e < best) best = e;
  }
  return best;
}

/** `player`'s ledger; a player nothing was counted for, or an invalid slot, reads zeroes. */
export function playerLedger(world: World, player: number): PlayerLedgerView {
  const carrier = ledgerCarrier(world, player);
  return carrier === null ? NO_LEDGER : world.get(carrier, PlayerLedgers);
}

/** {@link playerLedger} detached from the live ledger, for a reader that keeps or posts it. */
export function playerLedgerCopy(world: World, player: number): PlayerLedger {
  const ledger = playerLedger(world, player);
  return {
    humansDied: ledger.humansDied,
    soldiersDied: ledger.soldiersDied,
    humansKilled: ledger.humansKilled,
    settlersBorn: ledger.settlersBorn,
    settlersTrained: new Map(ledger.settlersTrained),
    buildingsFinished: ledger.buildingsFinished,
    goodsProduced: new Map(ledger.goodsProduced),
    goodsConsumed: new Map(ledger.goodsConsumed),
    goodsTradedIn: new Map(ledger.goodsTradedIn),
    goodsTradedOut: new Map(ledger.goodsTradedOut),
    goodsSharedIn: new Map(ledger.goodsSharedIn),
    goodsSharedOut: new Map(ledger.goodsSharedOut),
  };
}

/** The war counters of {@link playerLedger}. */
export function playerTally(world: World, player: number): DeepReadonly<PlayerTally> {
  return playerLedger(world, player);
}

/** Count one human of `player` dead. An unowned casualty - wildlife, a neutral settler - belongs to
 *  no ledger and is skipped. */
export function recordHumanDeath(world: World, player: number | undefined, soldier: boolean): void {
  writeLedger(world, player, (ledger) => {
    ledger.humansDied++;
    if (soldier) ledger.soldiersDied++;
  });
}

/** Credit `player` with one human killed. A shot credits its side, so a dead archer's arrow still counts. */
export function recordHumanKill(world: World, player: number | undefined): void {
  writeLedger(world, player, (ledger) => {
    ledger.humansKilled++;
  });
}

/** Raise `player`'s `count` by one; an unowned subject is skipped. */
export function recordLedgerCount(world: World, player: number | undefined, count: LedgerCount): void {
  writeLedger(world, player, (ledger) => {
    ledger[count]++;
  });
}

/** Count one settler of `player` trained into `jobType`. */
export function recordSettlerTrained(world: World, player: number | undefined, jobType: number): void {
  writeLedger(world, player, (ledger) => addTo(ledger.settlersTrained, jobType, 1));
}

/** Count `amount` units of `goodType` on `player`'s `flow`; nothing for no units or an unowned source. */
export function recordGoods(
  world: World,
  player: number | undefined,
  flow: GoodsFlow,
  goodType: number,
  amount: number,
): void {
  if (amount <= 0) return;
  writeLedger(world, player, (ledger) => addTo(ledger[flow], goodType, amount));
}

/**
 * Count `amount` units of `goodType` passing from `giver`'s stock to `taker`'s, as each side's shared
 * flow: called where a unit leaves or enters a store in another player's hands. Nothing between a
 * player's own, or with an unowned side.
 */
export function recordGoodsShared(
  world: World,
  giver: number | undefined,
  taker: number | undefined,
  goodType: number,
  amount: number,
): void {
  if (giver === undefined || taker === undefined || giver === taker) return;
  recordGoods(world, giver, 'goodsSharedOut', goodType, amount);
  recordGoods(world, taker, 'goodsSharedIn', goodType, amount);
}

/** Units one equipment slot holds. */
export const GEAR_SLOT_UNITS = 1;

/** Count the unit in one of `player`'s equipment slots consumed: it wore out or was discarded part-used. */
export function recordGearDiscarded(world: World, player: number | undefined, goodType: number): void {
  recordGoods(world, player, 'goodsConsumed', goodType, GEAR_SLOT_UNITS);
}

function addTo(counts: Map<number, number>, key: number, amount: number): void {
  counts.set(key, (counts.get(key) ?? 0) + amount);
}

/** `player`'s ledger carrier, made with an empty ledger on its first count; null for no valid player. */
export function ensureLedgerCarrier(world: World, player: number | undefined): Entity | null {
  if (player === undefined || !isValidPlayer(player)) return null;
  const carrier = ledgerCarrier(world, player);
  if (carrier !== null) return carrier;
  const created = world.create();
  world.add(created, PlayerLedgers, { ...emptyLedger(), player });
  return created;
}

function writeLedger(world: World, player: number | undefined, apply: (ledger: PlayerLedger) => void): void {
  const carrier = ensureLedgerCarrier(world, player);
  if (carrier !== null) apply(world.mut(carrier, PlayerLedgers));
}
