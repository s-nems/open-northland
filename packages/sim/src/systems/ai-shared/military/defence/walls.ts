import { hexDistanceBetween } from '@open-northland/data';
import type { Entity, World } from '../../../../ecs/world.js';
import type { NodeId, TerrainGraph } from '../../../../nav/terrain/index.js';
import { buildingBodyNodes } from '../../../conflict/target-node.js';
import type { MapContext } from '../../../context.js';
import { entityNode } from '../../../spatial/nodes.js';

// The defence measures its bands from a building's walls: the house bow shoots from the nearest wall
// (`conflict/shelter-fire.ts`) and a siege engine or a bowman aims at it (`conflict/target-node.ts`), so a
// band read from the anchor of a wide building would let a catapult hit it from outside the band.

/** Per held body (`buildingBodyNodes` keeps one array per building until it changes or moves): how far its
 *  farthest wall stands from its anchor. */
const spans = new WeakMap<readonly NodeId[], number>();

/** How far `building`'s farthest wall stands from its anchor, in map points: what a band measured from the
 *  walls reaches past the same band measured from the anchor. */
export function wallSpanOf(world: World, ctx: MapContext, terrain: TerrainGraph, building: Entity): number {
  const body = buildingBodyNodes(world, ctx, terrain, building);
  const span = spans.get(body);
  if (span !== undefined) return span;
  const anchor = entityNode(world, terrain, building);
  return spanOf(terrain, body, terrain.xOf(anchor), terrain.yOf(anchor));
}

function spanOf(terrain: TerrainGraph, body: readonly NodeId[], x: number, y: number): number {
  let span = spans.get(body);
  if (span === undefined) {
    span = 0;
    for (const node of body)
      span = Math.max(span, hexDistanceBetween(x, y, terrain.xOf(node), terrain.yOf(node)));
    spans.set(body, span);
  }
  return span;
}

/** A building's anchor, wall span and body read once, for a pass that measures many points against it. */
export interface WallGauge {
  readonly x: number;
  readonly y: number;
  readonly span: number;
  readonly body: readonly NodeId[];
}

export function wallGaugeOf(
  world: World,
  ctx: MapContext,
  terrain: TerrainGraph,
  building: Entity,
): WallGauge {
  const body = buildingBodyNodes(world, ctx, terrain, building);
  const anchor = entityNode(world, terrain, building);
  const x = terrain.xOf(anchor);
  const y = terrain.yOf(anchor);
  return { x, y, span: spanOf(terrain, body, x, y), body };
}

/** The map-point distance from `(x, y)` to `building`'s nearest wall, or null when it is past `band`. */
export function wallDistanceWithin(
  world: World,
  ctx: MapContext,
  terrain: TerrainGraph,
  building: Entity,
  band: number,
  x: number,
  y: number,
): number | null {
  return gaugeDistanceWithin(terrain, wallGaugeOf(world, ctx, terrain, building), band, x, y);
}

/** {@link wallDistanceWithin} off a read {@link WallGauge}: the anchor test turns away most points before
 *  the walls are read. */
export function gaugeDistanceWithin(
  terrain: TerrainGraph,
  gauge: WallGauge,
  band: number,
  x: number,
  y: number,
): number | null {
  if (hexDistanceBetween(x, y, gauge.x, gauge.y) > band + gauge.span) return null;
  let nearest = Number.POSITIVE_INFINITY;
  const { body } = gauge;
  for (let i = 0; i < body.length; i++) {
    const node = body[i] as NodeId;
    nearest = Math.min(nearest, hexDistanceBetween(x, y, terrain.xOf(node), terrain.yOf(node)));
  }
  return nearest <= band ? nearest : null;
}
