import { hexDistanceBetween } from '@open-northland/data';
import { PathFollow, PathRoute, Position, stopPoint } from '../../components/index.js';
import { type Fixed, fx } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import { worldDistance } from '../../nav/world-metric.js';
import type { SystemContext } from '../context.js';
import { stepTowardPoint } from '../movement/stepping.js';
import { walkPacePerTick } from '../movement/system.js';

/** Ticks per map point at speed 1. Original behavior: a shot over `d` map points flies `d * 8 / speed`
 *  ticks, so a bow's `speed 8` crosses one map point a tick. */
const FLIGHT_TICKS_PER_POINT_AT_SPEED_ONE = 8;

/** The flight time, in ticks, of a shot of extracted `speed` over `distance` map points: the time a lead
 *  reckons with. Original behavior. */
export function shotFlightTicks(distance: number, speed: number): number {
  return Math.trunc((distance * FLIGHT_TICKS_PER_POINT_AT_SPEED_ONE) / speed);
}

/**
 * The ticks after its release a shot of flight time `flight` strikes. Original behavior: the release tick
 * already counts toward the flight, so the shot strikes one tick short of it. Approximation: a flight of
 * one tick or less strikes the tick after the release rather than on it, so the arrow is seen at all.
 */
export function shotLandDelay(flight: number): number {
  return Math.max(1, flight - 1);
}

/** The map-point distance between two positions, measured node to node. */
export function mapPointDistance(from: { x: Fixed; y: Fixed }, to: { x: Fixed; y: Fixed }): number {
  return hexDistanceBetween(
    nodeHxOfPosition(from.x, from.y),
    nodeHyOfPosition(from.x, from.y),
    nodeHxOfPosition(to.x, to.y),
    nodeHyOfPosition(to.x, to.y),
  );
}

/**
 * Where a walking `target` will stand when a shot loosed from `from` comes down: its position carried
 * along its route by the pace it walks for the flight's ticks. Original behavior: a settler leads a
 * moving target by its step pace times the flight time to where it stands now, plus the part of its
 * current step already walked, which the target's position here already holds; a defence-mode building
 * does not lead. Following the route rather than the current heading is an approximation.
 */
export function leadPoint(
  world: World,
  ctx: SystemContext,
  from: { x: Fixed; y: Fixed },
  target: Entity,
  speed: number,
): { x: Fixed; y: Fixed } {
  const at = world.get(target, Position);
  const lead = { x: at.x, y: at.y };
  const pace = walkPacePerTick(world, ctx, target);
  const pf = world.tryGet(target, PathFollow);
  const route = world.tryGet(target, PathRoute);
  if (pace === null || pf === undefined || route === undefined) return lead;
  const stops = route.nodes;
  let budget = fx.mul(pace, fx.fromInt(shotFlightTicks(mapPointDistance(from, at), speed)));
  for (let i = pf.index; i < stops.length && budget > 0; i++) {
    const node = stops[i];
    if (node === undefined) break;
    const stop = stopPoint(route.width, node, leadStop);
    const leg = worldDistance(lead.x, lead.y, stop.x, stop.y);
    if (!stepTowardPoint(lead, stop, budget)) break;
    budget = fx.sub(budget, leg);
  }
  return lead;
}

/** {@link leadPoint}'s next stop, reused so a lead allocates none per stop. */
const leadStop = { x: 0 as Fixed, y: 0 as Fixed };

/** A shot's scatter reaches up to a quarter of its range. Original behavior. */
const SCATTER_RANGE_DIVISOR = 4;

/** A settler's aim roll spans 0..99. A roll at or under its fight points plus this base shoots true; a higher
 *  one scatters the more the further it overshoots. Original behavior. */
const AIM_ROLL_SPAN = 100;
const AIM_TRUE_BASE = 10;
const PERCENT = 100;

/**
 * The scatter of a settler's shot over `distance` nodes, by its personal fight points. A novice's long
 * shot mostly strays, and a bowman past 89 points never does. Original behavior, except that the original
 * reads the hits landed with a bow, where our rule reads the personal counter every weapon trains; the
 * caller spares a hero, who always shoots true.
 */
export function marksmanSpread(ctx: SystemContext, distance: number, fightPoints: number): number {
  return spreadForRoll(distance, fightPoints, ctx.rng.int(AIM_ROLL_SPAN));
}

function spreadForRoll(distance: number, fightPoints: number, roll: number): number {
  const threshold = fightPoints + AIM_TRUE_BASE;
  if (roll <= threshold) return 0;
  return Math.floor(((roll - threshold) * Math.floor(distance / SCATTER_RANGE_DIVISOR)) / roll);
}

/** The percent of a settler's shots with `fightPoints` that fly true: the rolls at or under its threshold. */
export function trueShotPct(fightPoints: number): number {
  return (Math.min(AIM_ROLL_SPAN, fightPoints + AIM_TRUE_BASE + 1) * PERCENT) / AIM_ROLL_SPAN;
}

/** The widest {@link marksmanSpread} a settler with `fightPoints` can draw over `distance` nodes: its worst roll. */
export function widestMarksmanSpread(distance: number, fightPoints: number): number {
  return spreadForRoll(distance, fightPoints, AIM_ROLL_SPAN - 1);
}

/** A defence-mode building's scatter divides its reach by a roll of 1..30. Original behavior. */
const SHELTER_SCATTER_ROLL_SPAN = 30;

/** The scatter of a defence-mode building's shot over `distance` nodes: most land true and a long one
 *  sometimes lands a few nodes off. Original behavior. */
export function shelterSpread(ctx: SystemContext, distance: number): number {
  return Math.floor(
    Math.floor(distance / SCATTER_RANGE_DIVISOR) / (ctx.rng.int(SHELTER_SCATTER_ROLL_SPAN) + 1),
  );
}

const scatterHalf = (spread: number): number => Math.floor(spread / 2);

/** The farthest {@link scatteredNode} shifts a mark along one axis for `spread`. */
export function widestScatterOffset(spread: number): number {
  return spread <= 0 ? 0 : spread - scatterHalf(spread);
}

/** `mark` shifted by a draw of up to `spread` nodes in each axis, centred on it. Original behavior. */
export function scatteredNode(
  ctx: SystemContext,
  terrain: TerrainGraph,
  mark: NodeId,
  spread: number,
): NodeId {
  if (spread <= 0) return mark;
  const half = scatterHalf(spread);
  const dx = ctx.rng.int(spread + 1) - half;
  const dy = ctx.rng.int(spread + 1) - half;
  return terrain.nodeAtClamped(terrain.xOf(mark) + dx, terrain.yOf(mark) + dy);
}
