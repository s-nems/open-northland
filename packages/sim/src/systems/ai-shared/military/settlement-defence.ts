import { BUILDING_KIND } from '@open-northland/data';
import {
  AiControl,
  aiControlEntity,
  Building,
  ComputerStrategy,
  computerModuleRuns,
  isPlayerDead,
  MapAiDefence,
  type MapAiDefenceState,
  Owner,
  operationMembersOf,
  WaveMarch,
} from '../../../components/index.js';
import { aiCommand, type PlayerCommand } from '../../../core/commands/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { TerrainGraph } from '../../../nav/terrain/index.js';
import { leashedAttack, strikeParty } from '../../conflict/leash.js';
import { forgetOffenders, liveOffenders } from '../../conflict/offenders.js';
import { strikeBackLeash } from '../../conflict/strike-back.js';
import type { System, SystemContext } from '../../context.js';
import { peaceGroundFor } from '../../match/peace.js';
import { hexNodeDistance } from '../../spatial/metric.js';
import { entityNode } from '../../spatial/nodes.js';
import { militaryDecisionDue } from '../cadence.js';
import { colonyGarrisons, homeBuildings } from '../home-roster.js';
import { isBuilt } from '../seat-roster.js';
import { type ArmyCensus, takeCensus } from './census.js';
import { assessSeatThreat, NO_THREAT, type SeatThreat } from './defence/danger.js';
import {
  alarmOrders,
  enlistOrders,
  MAP_AI_DEFENCE_REACH_POINTS,
  mannedTowers,
  raidOnTheSettlement,
  seatRaiders,
  seatVehicleThreats,
  sortieOrders,
  towerPostOrders,
} from './defence/index.js';
import {
  type IntruderAnswer,
  type IntruderAnswers,
  intruderAnswers,
  NO_INTRUDER_ANSWERS,
} from './defence/intruder-answers.js';
import { musterMilitia } from './defence/militia.js';
import { garrisonSlots } from './defence/posts.js';
import {
  type Raider,
  raidersNearAny,
  THREAT_STAND_DOWN_MARGIN_NODES,
  watchBandOf,
} from './defence/threat.js';
import { wallDistanceWithin, wallSpanOf } from './defence/walls.js';
import { mapAiSoldierClaims, plannedTowerCrew } from './ownership.js';

export interface SettlementDefence {
  readonly commands: readonly PlayerCommand[];
  readonly army: ArmyCensus;
  readonly available: readonly Entity[];
  readonly raid: Raider | null;
  readonly mapSorties: readonly { entity: Entity; state: MapAiDefenceState }[];
  /** The computer seat's weighed zones; empty for a seat the map AI defends. */
  readonly threat: SeatThreat;
  /** The computer seat's answers to unarmed intruders, applied by the defence system itself, since a
   *  leashed attack order has no command; the scouts it has no soldier for go to its militia. */
  readonly intruders: IntruderAnswers;
}

/** The last plan per world, with everything it was derived from. The defence system and the computer
 *  player's military module plan the same seat on the same tick with nothing written in between, so the
 *  second asks for a plan of an unchanged world. */
interface PlanMemo {
  readonly ctx: SystemContext;
  readonly terrain: TerrainGraph;
  readonly tick: number;
  readonly mutationVersion: number;
  readonly player: number;
  readonly autonomous: boolean;
  readonly plan: SettlementDefence;
}

const lastPlans = new WeakMap<World, PlanMemo>();

/** One allocation for both callers: map tasks and marching campaigns keep their soldiers; towers
 * take their posts, a nearby raid takes the remaining home force, and autonomous planning gets the rest. */
export function planSettlementDefence(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  autonomous = computerModuleRuns(world, player, 'military'),
): SettlementDefence {
  const mutationVersion = world.mutationVersion;
  const memo = lastPlans.get(world);
  if (
    memo !== undefined &&
    memo.mutationVersion === mutationVersion &&
    memo.tick === ctx.tick &&
    memo.ctx === ctx &&
    memo.terrain === terrain &&
    memo.player === player &&
    memo.autonomous === autonomous
  ) {
    return memo.plan;
  }
  const plan = deriveSettlementDefence(world, ctx, terrain, player, autonomous);
  // A plan whose derivation wrote the world no longer matches the world a repeat call would see.
  if (world.mutationVersion === mutationVersion) {
    lastPlans.set(world, { ctx, terrain, tick: ctx.tick, mutationVersion, player, autonomous, plan });
  }
  return plan;
}

function deriveSettlementDefence(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  autonomous: boolean,
): SettlementDefence {
  const owned = homeBuildings(world, ctx, player);
  const claimed = mapAiSoldierClaims(world, player);
  const census = takeCensus(world, ctx, player);
  const army = {
    ready: without(census.ready, claimed),
    awaitingWeapon: without(census.awaitingWeapon, claimed),
  };
  const marching = marchingMen(world, player, autonomous);
  const home = without(army.ready, marching);
  const raiders = seatRaiders(world, ctx, terrain, player);
  const posts = towerPostOrders(
    world,
    ctx,
    terrain,
    owned,
    home,
    autonomous ? 'computer-player' : 'map-ai',
    plannedTowerCrew(world, ctx, player),
    () => raiders,
  );
  const free = without(home, posts.claimed);
  // A raider on a peace partner's ground draws no sortie: the peace refuses the walk, so he would hold the
  // whole home band in refused orders for as long as he stands there.
  const peace = peaceGroundFor(world, player);
  const raidable = peace === null ? raiders : raiders.filter((raider) => !peace.bars(raider.x, raider.y));
  const guarded = autonomous ? computerGuard(world, ctx, terrain, player, owned, raidable) : owned;
  const raid = raidOnTheSettlement(world, ctx, terrain, guarded, raidable);
  const threat = autonomous
    ? assessSeatThreat(
        world,
        ctx,
        terrain,
        player,
        owned,
        raiders,
        liveOffenders(world, player, ctx.tick),
        new Set([...marching, ...claimed, ...colonyGarrisons(world, player)]),
      )
    : NO_THREAT;
  // A raid sends the whole free band, intruders among the raiders' targets.
  const answered =
    raid === null && threat.zones.length > 0
      ? intruderAnswers(world, ctx, terrain, player, threat, free)
      : NO_INTRUDER_ANSWERS;
  // Approximation: a map-controlled camp answers with nearby free soldiers, using the same reach
  // as its extra tower guards. A distant camp must not empty merely because both share a player.
  const threatened =
    raid === null
      ? []
      : owned.filter(
          (building) =>
            wallDistanceWithin(
              world,
              ctx,
              terrain,
              building,
              watchBandOf(world, ctx, building),
              raid.x,
              raid.y,
            ) !== null,
        );
  const responders = autonomous
    ? free
    : free.filter((soldier) =>
        threatened.some(
          (building) =>
            hexNodeDistance(
              terrain,
              entityNode(world, terrain, soldier),
              entityNode(world, terrain, building),
            ) <= MAP_AI_DEFENCE_REACH_POINTS,
        ),
      );
  const sortie = raid === null ? [] : sortieOrders(world, terrain, responders, raid);
  const mapSorties: { entity: Entity; state: MapAiDefenceState }[] = [];
  if (!autonomous && raid !== null) {
    for (const command of sortie) {
      if (command.kind !== 'attackMoveUnit') continue;
      const here = entityNode(world, terrain, command.entity);
      let camp: Entity | undefined;
      let distance = Number.POSITIVE_INFINITY;
      for (const building of threatened) {
        const near = hexNodeDistance(terrain, here, entityNode(world, terrain, building));
        if (near < distance || (near === distance && (camp === undefined || building < camp))) {
          camp = building;
          distance = near;
        }
      }
      if (camp === undefined) continue;
      const centre = terrain.coordsOf(entityNode(world, terrain, camp));
      const home = terrain.coordsOf(here);
      mapSorties.push({
        entity: command.entity,
        state: {
          player,
          centre: { hx: centre.x, hy: centre.y },
          home: { hx: home.x, hy: home.y },
          radius:
            watchBandOf(world, ctx, camp) +
            wallSpanOf(world, ctx, terrain, camp) +
            THREAT_STAND_DOWN_MARGIN_NODES,
          threat: raid.entity,
          returning: false,
        },
      });
    }
  }
  return {
    army,
    available: raid === null ? without(free, answered.claimed) : [],
    raid,
    mapSorties,
    threat,
    intruders: answered,
    commands: [
      ...enlistOrders(world, ctx, player),
      ...alarmOrders(world, ctx, terrain, owned, raiders, seatVehicleThreats(world, ctx, terrain, player)),
      ...posts.commands,
      ...sortie,
    ],
  };
}

/** The fewest enemy fighters seen about a settlement that make a big attack (authored): a computer raid
 *  band's size. A scripted wave comes into sight a few men at a time, so anything from a raid band up is
 *  read as the wave's head, and a lone scout or a pair of wolves is chased as anywhere else. */
export const BIG_ATTACK_FIGHTERS = 4;

/** Whether a computer seat's last posture review found its strongest enemy clearly stronger: such a seat
 *  fights under its towers ({@link coveredCore}), and its army waits at its base while it launches no wave. */
export function seatOutmatched(world: World, player: number): boolean {
  return militaryStrategyOf(world, player)?.evidence.includes('outmatched') === true;
}

/** Whether a computer seat's last posture review found a scripted or map-AI attack on it ahead or under
 *  way: such a seat's army stands under its towers on the attack side and meets a big attack there. */
export function seatAwaitsScriptedAttack(world: World, player: number): boolean {
  const threatIn = militaryStrategyOf(world, player)?.threatInTicks;
  return threatIn !== undefined && threatIn !== null;
}

function militaryStrategyOf(world: World, player: number) {
  const carrier = aiControlEntity(world, player);
  return carrier === null ? undefined : world.tryGet(carrier, ComputerStrategy)?.military;
}

/**
 * The buildings a computer seat sorties for. A seat awaiting a scripted attack meets one of
 * {@link BIG_ATTACK_FIGHTERS} or more only inside its manned towers' reach, or at its stores behind them
 * (owner ruling: the army meets the big attacks together under the tower line, never out past it); a
 * smaller band is answered as anywhere else. An outmatched seat fights under its towers and stores
 * ({@link coveredCore}); every other seat for all it owns.
 */
function computerGuard(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  owned: readonly Entity[],
  raiders: readonly Raider[],
): readonly Entity[] {
  if (
    seatAwaitsScriptedAttack(world, player) &&
    raidersNearAny(world, ctx, terrain, owned, raiders).length >= BIG_ATTACK_FIGHTERS
  ) {
    const towers = mannedTowers(world, ctx, owned);
    if (towers.length > 0) return [...towers, ...storesOf(world, ctx, owned)].sort((a, b) => a - b);
  }
  return seatOutmatched(world, player) ? coveredCore(world, ctx, owned) : owned;
}

/** Whether `e` is a standing store. */
function isStandingStore(world: World, ctx: SystemContext, e: Entity): boolean {
  const kind = contentIndex(ctx.content).buildings.get(world.get(e, Building).buildingType)?.kind;
  return isBuilt(world, e) && kind === BUILDING_KIND.storage;
}

/** The standing stores of `owned`. */
function storesOf(world: World, ctx: SystemContext, owned: readonly Entity[]): Entity[] {
  return owned.filter((e) => isStandingStore(world, ctx, e));
}

/**
 * The buildings an outmatched computer seat sorties for: its standing towers and stores, the heart of the
 * town under the towers' bows. Owner ruling (survive at any cost, heavy defence on the towers): such a seat
 * fights raiders under its towers and never walks its army out to meet a wave past them, where a scripted
 * wave cuts it down in the open.
 */
function coveredCore(world: World, ctx: SystemContext, owned: readonly Entity[]): readonly Entity[] {
  return owned.filter(
    (e) => isStandingStore(world, ctx, e) || (isBuilt(world, e) && garrisonSlots(world, ctx, e).size > 0),
  );
}

/** `men` less those in `taken`, in order; `men` itself when nothing is taken. */
function without(men: readonly Entity[], taken: ReadonlySet<Entity>): readonly Entity[] {
  return taken.size === 0 ? men : men.filter((e) => !taken.has(e));
}

/** The men a seat's own military planning keeps out of home defence: its marching wave's and those of
 *  its other operations (a raid); none while that planning does not run. */
export function marchingMen(world: World, player: number, autonomous: boolean): Set<Entity> {
  const marching = autonomous ? operationMembersOf(world, player) : new Set<Entity>();
  if (!autonomous) return marching;
  for (const carrier of world.query(WaveMarch, Owner)) {
    if (world.get(carrier, Owner).player !== player) continue;
    for (const e of world.get(carrier, WaveMarch).men) marching.add(e);
  }
  return marching;
}

/** Local protection remains active for map AI even when autonomous military planning is disabled. */
export const settlementDefenceSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  // Collected before planning, since a plan adds components; only the seats whose slot this is.
  const seats: { readonly player: number; readonly mapAiEnabled: boolean }[] = [];
  for (const e of world.query(AiControl)) {
    const seat = world.get(e, AiControl);
    if (militaryDecisionDue(ctx.tick, seat.player, seat.computerEnabled)) seats.push(seat);
  }
  seats.sort((a, b) => a.player - b.player);
  for (const seat of seats) {
    if (isPlayerDead(world, seat.player)) continue;
    const autonomous = computerModuleRuns(world, seat.player, 'military');
    if (!seat.mapAiEnabled && !autonomous) continue;
    if (autonomous) forgetOffenders(world, seat.player, ctx.tick);
    const plan = planSettlementDefence(world, ctx, terrain, seat.player, autonomous);
    for (const { entity, state } of plan.mapSorties) world.add(entity, MapAiDefence, state);
    for (const command of plan.commands) {
      ctx.commands.enqueue(aiCommand(seat.player, command, 'settlement-defence'));
    }
    answerIntruders(world, ctx, terrain, seat.player, plan.intruders.answers);
    if (autonomous) musterMilitia(world, ctx, terrain, seat.player, plan.threat, plan.intruders.scoutChases);
  }
};

/** Send the soldiers each answer names at its intruder on his zone's leash, or, with none, the first free
 *  civilians it lists on their own strike-back leash. */
function answerIntruders(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  answers: readonly IntruderAnswer[],
): void {
  const origin = { player, source: 'settlement-defence' } as const;
  for (const { intruder, leash, soldiers, people } of answers) {
    for (const e of soldiers) leashedAttack(world, ctx, e, intruder, { ...leash }, origin);
    if (people.length > 0) {
      strikeParty(world, ctx, terrain, intruder, people, null, origin, (e) =>
        strikeBackLeash(world, terrain, e),
      );
    }
  }
}
