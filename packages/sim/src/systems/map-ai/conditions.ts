import {
  hexDistanceBetween,
  MAP_AI_CONDITION_SLOTS,
  type MapAiCondition,
  stanceOfCode,
} from '@open-northland/data';
import {
  aiExternalFlagRaised,
  Building,
  diplomacyStance,
  hasMetContact,
  MAP_AI_TICK_NEVER,
  MAX_PLAYERS,
  type MapAiConditionRecord,
  missionCounters,
  missionStateExists,
  Owner,
  Position,
  playerTally,
  Settler,
  wasAttackedBy,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import { isBuilt, ownedSettlers } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { counterHolds } from '../missions/goals/counters.js';
import { goodsGlobalHolds } from '../missions/goals/goods.js';
import { populationHolds } from '../missions/goals/population.js';
import { playerMoveables, unitsNearBuildings } from '../missions/goals/proximity.js';
import { defenceDiedHolds } from '../missions/goals/standing.js';
import { isFighter } from '../readviews/index.js';

// The condition slots of one seat's program, as the original's scripted AI handler reads them
// (`docs/formats/MISSIONS.md`, AI data).

/** The two fixed condition references a task or an `OnConditions` slot may name instead of a slot. */
export const CONDITION_ALWAYS = 100000;
export const CONDITION_NEVER = 100001;

/** The player a range condition names to mean any player. */
export const ANY_PLAYER = 20;

/** The `OnConditions` combinators. */
const ALL_OF = 1;
const ANY_OF = 2;
const NOT_THE_ONE = 3;
const EITHER_OF_TWO = 4;

/** Handler turns between rechecks: a scan over the map's creatures or houses every tenth turn, every
 *  other kind every turn. */
export const RANGE_SCAN_TURNS = 10;
/** A recheck repeats while a pass changed something, this many passes at most. */
const RECHECK_PASSES = 10;
/** `OnPlayerDead` is not judged before this tick. */
const PLAYER_DEAD_AFTER_TICK = 720;
/** The tick an `OnTimer` counts its first delay from: the program loads with the map. */
const PROGRAM_LOAD_TICK = 0;

/** Whether a task or `OnConditions` reference holds: the fixed answers, else a declared slot's state. */
export function conditionActive(records: readonly (MapAiConditionRecord | null)[], ref: number): boolean {
  if (ref === CONDITION_ALWAYS) return true;
  if (ref === CONDITION_NEVER || ref >= MAP_AI_CONDITION_SLOTS) return false;
  return records[ref]?.active ?? false;
}

/** The program's declared conditions by slot, first declaration winning as the loader refuses a slot
 *  already set; a slot nothing declares is null. */
export function conditionsBySlot(script: readonly MapAiCondition[]): (MapAiCondition | null)[] {
  const bySlot: (MapAiCondition | null)[] = [];
  for (const def of script) {
    if (def.slot >= MAP_AI_CONDITION_SLOTS || bySlot[def.slot] != null) continue;
    while (bySlot.length <= def.slot) bySlot.push(null);
    bySlot[def.slot] = def;
  }
  return bySlot;
}

export function freshConditionRecord(): MapAiConditionRecord {
  return { active: false, activatedTick: MAP_AI_TICK_NEVER, deactivatedTick: MAP_AI_TICK_NEVER };
}

/**
 * Re-judge every slot due on `turn`, repeating while a pass changed a slot (a slot that reads others
 * settles within the same turn), and say whether any slot changed. Turn 0 judges every slot.
 */
export function recheckConditions(
  world: World,
  ctx: SystemContext,
  seat: number,
  bySlot: readonly (MapAiCondition | null)[],
  records: (MapAiConditionRecord | null)[],
  turn: number,
): boolean {
  let changedAny = false;
  for (let pass = 0; pass < RECHECK_PASSES; pass++) {
    let changed = false;
    for (let slot = 0; slot < bySlot.length; slot++) {
      const def = bySlot[slot];
      const record = records[slot];
      if (def == null || record == null) continue;
      if (turn !== 0 && turn % recheckTurns(def) !== 0) continue;
      // A sticky slot that holds can no longer change, so its scan is spared.
      if (record.active && isSticky(def)) continue;
      const verdict = judge(world, ctx, seat, def, records);
      if (verdict === undefined) continue;
      if (setCondition(record, isSticky(def), verdict, ctx.tick)) changed = true;
    }
    changedAny ||= changed;
    if (!changed) break;
  }
  return changedAny;
}

function recheckTurns(def: MapAiCondition): number {
  switch (def.kind) {
    case 'onCreatureInRange':
    case 'onHouseInRange':
    case 'onForceInRange':
    case 'onEnemyNearBuildings':
      return RANGE_SCAN_TURNS;
    default:
      return 1;
  }
}

/** A sticky slot never falls back once it has held: the line's flag, fixed on for the kinds that carry
 *  none (the attacked-by mark never clears either) and off for the external flag and the timer. */
function isSticky(def: MapAiCondition): boolean {
  switch (def.kind) {
    case 'true':
    case 'onTime':
    case 'onRandomTime':
    case 'onPlayerDead':
    case 'onPlayerAttacked':
      return true;
    case 'onExternal':
    case 'onTimer':
      return false;
    default:
      return def.sticky;
  }
}

/** Write `value` over the record when it differs and the slot may still change; the change's tick is
 *  kept for the delayed and timer kinds. True when the record changed. */
function setCondition(record: MapAiConditionRecord, sticky: boolean, value: boolean, tick: number): boolean {
  if (record.active === value || (record.active && sticky)) return false;
  record.active = value;
  if (value) record.activatedTick = tick;
  else record.deactivatedTick = tick;
  return true;
}

/** The slot's verdict now, or undefined for a kind that leaves the slot as it is this turn. A random
 *  time draws its tick from the seeded generator on its first judging and keeps it in its record. */
function judge(
  world: World,
  ctx: SystemContext,
  seat: number,
  def: MapAiCondition,
  records: readonly (MapAiConditionRecord | null)[],
): boolean | undefined {
  switch (def.kind) {
    case 'true':
      return true;
    case 'onTime':
      return ctx.tick >= def.ticks;
    case 'onConditions':
      return combine(def.mode, def.slots, records);
    case 'onConditionChangeDelayed': {
      const source = records[def.source];
      if (source == null) return false;
      const since = def.onActivation ? source.activatedTick : source.deactivatedTick;
      return since !== MAP_AI_TICK_NEVER && ctx.tick >= since + def.delayTicks;
    }
    case 'onDiplomacyChange':
      return diplomacyStance(world, def.from, def.to) === stanceOfCode(def.state);
    case 'onCreatureInRange':
      return creatureInRange(world, ctx, seat, def);
    case 'onHouseInRange':
      return houseInRange(world, seat, def);
    case 'onPlayerSeen':
      // The recorded contact alone: no seat meets itself and nobody meets anyone with fog off, where
      // the rule check holds at once.
      return hasMetContact(world, def.seer, def.seen);
    case 'onPlayerDead':
      if (ctx.tick <= PLAYER_DEAD_AFTER_TICK) return undefined;
      return ownedSettlers(world, def.player).length === 0;
    case 'onNumberOfSoldiers':
      return def.count <= soldierCount(world, ctx, def.player);
    case 'onExternal':
      return aiExternalFlagRaised(world, seat, def.slot);
    case 'onTimer': {
      const record = records[def.slot];
      if (record == null) return undefined;
      if (record.active) return ctx.tick < record.activatedTick + def.activeTicks;
      const since =
        record.activatedTick === MAP_AI_TICK_NEVER
          ? PROGRAM_LOAD_TICK + def.delayTicks
          : record.deactivatedTick + def.inactiveTicks;
      return ctx.tick > since;
    }
    case 'onPlayerAttacked':
      return wasAttackedBy(world, def.victim, def.attacker);
    case 'onGoods':
      return goodsGlobalHolds(world, ctx, def.player, def.good, def.amount);
    case 'onPopulation':
      return populationHolds(world, def.player, def.count);
    case 'onCasualties':
      return playerTally(world, def.player)[def.tally] >= def.count;
    case 'onCounter':
      // Before the script loads its counters, the slot waits.
      if (!missionStateExists(world)) return undefined;
      return counterHolds(missionCounters(world)[def.counter], def.comparison, def.value);
    case 'onForceInRange':
      return forceInRange(world, ctx, seat, def);
    case 'onDefenceless':
      return defenceDiedHolds(world, ctx, def.player);
    case 'onEnemyNearBuildings':
      return unitsNearBuildings(world, def.player, def.range, enemyUnits(world, ctx, def));
    case 'onRandomTime': {
      const record = records[def.slot];
      if (record == null) return undefined;
      record.drawnTick ??= def.minTicks + ctx.rng.int(Math.max(def.maxTicks - def.minTicks, 0) + 1);
      return ctx.tick >= record.drawnTick;
    }
  }
}

/** `OnConditions`: the referenced slots under the line's combinator; a mode the loader does not know
 *  leaves the slot alone. */
function combine(
  mode: number,
  slots: readonly number[],
  records: readonly (MapAiConditionRecord | null)[],
): boolean | undefined {
  const active = (ref: number): boolean => conditionActive(records, ref);
  const [first, second] = slots;
  switch (mode) {
    case ALL_OF:
      return slots.every(active);
    case ANY_OF:
      return slots.some(active);
    case NOT_THE_ONE:
      return first === undefined ? true : !active(first);
    case EITHER_OF_TWO:
      return (first !== undefined && active(first)) !== (second !== undefined && active(second));
    default:
      return undefined;
  }
}

/** A human of another player (or of the seat itself when the line names it) standing inside the
 *  range, narrowed to enemies and to soldiers as the line asks. Approximation: the original also
 *  counts owned animals and vehicles, which this build's seats do not field in a fight. */
function creatureInRange(
  world: World,
  ctx: SystemContext,
  seat: number,
  def: Extract<MapAiCondition, { kind: 'onCreatureInRange' }>,
): boolean {
  for (const e of world.query(Settler, Owner, Position)) {
    const owner = world.get(e, Owner).player;
    if (owner === seat && def.player !== seat) continue;
    if (def.player !== ANY_PLAYER && def.player !== owner) continue;
    if (def.enemiesOnly && diplomacyStance(world, seat, owner) !== 'enemy') continue;
    if (def.soldiersOnly && !isFighter(world, ctx.content, e)) continue;
    if (inRange(world, e, def.x, def.y, def.range)) return true;
  }
  return false;
}

/** A house of the named player (any but the seat's own for 20) inside the range, of the named type
 *  when one is named, finished when asked, and of an enemy when asked. */
function houseInRange(
  world: World,
  seat: number,
  def: Extract<MapAiCondition, { kind: 'onHouseInRange' }>,
): boolean {
  for (const e of world.query(Building, Owner, Position)) {
    const owner = world.get(e, Owner).player;
    if (def.player === ANY_PLAYER ? owner === seat : owner !== def.player) continue;
    if (def.finishedOnly && !isBuilt(world, e)) continue;
    if (def.houseType !== 0 && world.get(e, Building).buildingType !== def.houseType) continue;
    if (def.enemiesOnly && diplomacyStance(world, seat, owner) !== 'enemy') continue;
    if (inRange(world, e, def.x, def.y, def.range)) return true;
  }
  return false;
}

/** Percent, the whole a force ratio is a share of. */
const WHOLE_PCT = 100;

/**
 * The seat's own soldiers inside the range number at least `ownPct` percent of the soldiers there of
 * the seats it stands as an enemy to; true while no enemy soldier stands there. One walk over the
 * settlers, as {@link creatureInRange} makes, on the range conditions' turns.
 */
function forceInRange(
  world: World,
  ctx: SystemContext,
  seat: number,
  def: Extract<MapAiCondition, { kind: 'onForceInRange' }>,
): boolean {
  let own = 0;
  let enemies = 0;
  for (const e of world.query(Settler, Owner, Position)) {
    const owner = world.get(e, Owner).player;
    const mine = owner === seat;
    if (!mine && diplomacyStance(world, seat, owner) !== 'enemy') continue;
    if (!isFighter(world, ctx.content, e) || !inRange(world, e, def.x, def.y, def.range)) continue;
    if (mine) own++;
    else enemies++;
  }
  return own * WHOLE_PCT >= enemies * def.ownPct;
}

/** The people and vehicles of every seat `def.player` stands as an enemy to, only the fighters with
 *  `soldiersOnly`, walked lazily so the check stops at the first in range. */
function* enemyUnits(
  world: World,
  ctx: SystemContext,
  def: Extract<MapAiCondition, { kind: 'onEnemyNearBuildings' }>,
): Generator<Entity> {
  for (let player = 0; player < MAX_PLAYERS; player++) {
    if (player === def.player || diplomacyStance(world, def.player, player) !== 'enemy') continue;
    if (!def.soldiersOnly) yield* playerMoveables(world, player);
    else for (const e of ownedSettlers(world, player)) if (isFighter(world, ctx.content, e)) yield e;
  }
}

function inRange(world: World, e: Entity, hx: number, hy: number, range: number): boolean {
  const at = world.get(e, Position);
  const node = nodeOfPosition(at.x, at.y);
  return hexDistanceBetween(node.hx, node.hy, hx, hy) < range;
}

/** The soldiers a player fields, heroes and fighting monsters among them, as its statistics count them. */
function soldierCount(world: World, ctx: SystemContext, player: number): number {
  let count = 0;
  for (const e of ownedSettlers(world, player)) if (isFighter(world, ctx.content, e)) count++;
  return count;
}
