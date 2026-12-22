import type { FootprintCell } from '@open-northland/data';
import {
  buildingCostFactor,
  GateControl,
  Health,
  LandscapeResource,
  ownerOf,
  Palisade,
  Position,
  Stockpile,
  stampOwner,
  UnderConstruction,
  WallFoundation,
} from '../../components/index.js';
import { fx } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import { scatterSpilledStock, spilledStockOf } from '../economy/goods-spill.js';
import { ruledBuildingPool } from '../match/strength-rules.js';
import { scaledBill } from '../stores/construction.js';
import { palisadeType, removePalisade } from './index.js';

type FoundationWall = Readonly<{
  gfxIndex: number;
  tribe: number;
  walk: readonly FootprintCell[];
  placementWalk: readonly FootprintCell[];
  construction: readonly { goodType: number; amount: number }[];
  repairPerStrike: number;
  gate: null | { open: boolean; counterpartGfxIndex: number };
  piece?: true | undefined;
}>;

interface FoundationFields {
  readonly gfxIndex: number;
  readonly tribe: number;
  readonly walk: FootprintCell[];
  readonly placementWalk: FootprintCell[];
  readonly construction: { goodType: number; amount: number }[];
  readonly repairPerStrike: number;
  readonly gate: null | { open: boolean; counterpartGfxIndex: number };
  readonly piece?: true | undefined;
  readonly maxHitpoints: number;
}

/** What the foundation rebuilds: the same wall row, or the closed counterpart of an open gate so the
 * rebuilt gate closes its passage. Null when an open gate's closed row cannot be read. */
function foundationFields(
  world: World,
  ctx: SystemContext,
  wall: FoundationWall,
  maxHitpoints: number,
): FoundationFields | null {
  if (wall.gate === null || wall.gate.open === false) {
    return {
      gfxIndex: wall.gfxIndex,
      tribe: wall.tribe,
      walk: wall.walk.map((cell) => ({ ...cell })),
      placementWalk: wall.placementWalk.map((cell) => ({ ...cell })),
      construction: wall.construction.map((line) => ({ ...line })),
      repairPerStrike: wall.repairPerStrike,
      gate: wall.gate === null ? null : { ...wall.gate },
      ...(wall.piece === true ? { piece: true as const } : {}),
      maxHitpoints,
    };
  }
  // An open gate leaves its closed counterpart's full passage body for the rebuild.
  const terrain = ctx.terrain;
  const type = terrain === undefined ? undefined : palisadeType(terrain, wall.gate.counterpartGfxIndex);
  const closed = type?.wall;
  if (type === undefined || closed === undefined || closed.gate === undefined || closed.gate.open) {
    return null;
  }
  return {
    gfxIndex: type.typeId,
    tribe: wall.tribe,
    walk: type.walk.map((cell) => ({ ...cell })),
    placementWalk: wall.placementWalk.map((cell) => ({ ...cell })),
    construction: scaledBill(closed.construction, buildingCostFactor(world)),
    repairPerStrike: closed.repairPerStrike,
    gate: { ...closed.gate },
    ...(wall.piece === true ? { piece: true as const } : {}),
    maxHitpoints: ruledBuildingPool(world, closed.maxHitpoints),
  };
}

/**
 * Project rule, not extracted behavior (the original is not confirmed to leave anything behind): a
 * finished, owned wall or gate destroyed in combat leaves a foundation at its node, even while the
 * attackers are still near. A stone wall piece keeps its `piece` flag, and a gate keeps its desired
 * {@link GateControl} mode. The old entity is removed as on any razing; a fresh unfinished wall site
 * takes its place, marked {@link WallFoundation}, so old attack orders on the fallen wall do not follow
 * it. Returns false when the entity should be razed with nothing left: a neutral wall, an unfinished
 * site, or an open gate whose closed row cannot be read. The caller razes it then.
 */
export function replacePalisadeWithFoundation(world: World, ctx: SystemContext, e: Entity): boolean {
  if (world.has(e, UnderConstruction)) return false;
  const owner = ownerOf(world, e);
  const health = world.tryGet(e, Health);
  const wall = world.tryGet(e, Palisade);
  const pos = world.tryGet(e, Position);
  if (
    owner === undefined ||
    health === undefined ||
    health.hitpoints > 0 ||
    wall === undefined ||
    pos === undefined
  ) {
    return false;
  }
  const fields = foundationFields(world, ctx, wall, health.max);
  if (fields === null) return false;
  const x = pos.x;
  const y = pos.y;
  const landscapeId = world.tryGet(e, LandscapeResource)?.id;
  const gateMode = world.tryGet(e, GateControl)?.mode;
  const spill = spilledStockOf(world, e);
  removePalisade(world, ctx, e);
  scatterSpilledStock(world, ctx, spill);

  const foundation = world.create();
  world.add(foundation, Position, { x, y });
  world.add(foundation, Palisade, {
    gfxIndex: fields.gfxIndex,
    tribe: fields.tribe,
    built: fx.fromInt(0),
    walk: fields.walk,
    placementWalk: fields.placementWalk,
    construction: fields.construction,
    repairPerStrike: fields.repairPerStrike,
    reservation: null,
    gate: fields.gate,
    ...(fields.piece === true ? { piece: true as const } : {}),
  });
  world.add(foundation, Health, { hitpoints: 1, max: fields.maxHitpoints });
  world.add(foundation, Stockpile, { amounts: new Map<number, number>() });
  world.add(foundation, UnderConstruction, { labor: fx.fromInt(0) });
  world.add(foundation, WallFoundation, {});
  if (fields.gate !== null && gateMode !== undefined) world.add(foundation, GateControl, { mode: gateMode });
  if (landscapeId !== undefined) world.add(foundation, LandscapeResource, { id: landscapeId });
  stampOwner(world, foundation, owner);
  return true;
}
