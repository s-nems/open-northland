import { HOUSE_LANDSCAPE_OVERLAY_SLOTS } from '@open-northland/data';
import {
  Building,
  HouseLandscapeOverlays,
  MAX_BUILDING_LEVEL,
  OwnPool,
  ownerOf,
  Position,
  UnlimitedStock,
  UpgradeLocked,
} from '../../../components/index.js';
import { type LookEntry, lookById, lookOfType } from '../../../core/content-index/looks.js';
import {
  buildingChainBaseOf,
  type ContentIndex,
  contentIndex,
  stageOfLevel,
} from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { type HalfCellNode, hexDistance, nodeOfPosition } from '../../../nav/halfcell.js';
import { assembleBuilding, placeBuilding } from '../../command/placement.js';
import type { SystemContext } from '../../context.js';
import { clearUpgradeGround } from '../../economy/upgrade-ground.js';
import { lookPlacementProbe } from '../../footprint/index.js';
import { removeBuildingSilently } from '../../lifecycle/cleanup.js';
import { houseLookOf } from '../../readviews/index.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHouses } from '../targets.js';

/** How far from its point a `SetHouse` looks for ground its footprint fits (reading). */
const HOUSE_SEARCH_RANGE = 12;

/** How many houses one `SetHouseExtensionLevel` rebuilds (reading). */
const EXTENSION_LEVEL_CAP = 10;

/**
 * Place a house at the nearest spot its footprint fits within {@link HOUSE_SEARCH_RANGE} of the
 * line's point, finished or as a construction site. The tech gate does not apply: a script places
 * what the map author wrote, whatever the player has unlocked.
 */
export function placeScriptedHouse(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetHouse' }>,
): void {
  const { world, ctx } = pass;
  const index = contentIndex(ctx.content);
  const look = lookById(index.looks, op.houseName.look);
  if (look === undefined || !index.commandBuildings.has(look.typeId)) {
    pass.reportFailed(mission, op.opcode); // the map named a house its own content does not declare
    return;
  }
  const spot = nearestBuildableSpot(world, ctx, look, op.point);
  if (spot === null) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  placeBuilding(
    world,
    ctx,
    {
      kind: 'placeBuilding',
      look: look.id,
      x: spot.hx,
      y: spot.hy,
      owner: op.player,
      underConstruction: !op.built,
      force: true,
      missionId: op.objectId,
      stage: op.houseName.stage,
    },
    false,
  );
}

/**
 * Original behavior: each house stamped with the id, up to {@link EXTENSION_LEVEL_CAP}, is removed and set
 * again on its anchor, finished at the new level with the same owner and id; its workers, residents and
 * stock go with the old house. A level no look of the house's chain draws fails the line.
 */
export function setScriptedHouseLevel(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetHouseExtensionLevel' }>,
): void {
  const { world, ctx } = pass;
  const index = contentIndex(ctx.content);
  for (const e of missionHouses(world, op.objectId).slice(0, EXTENSION_LEVEL_CAP)) {
    const standing = houseLookOf(ctx.content, world.get(e, Building));
    const at = standing === undefined ? undefined : lookAtLevel(index, standing, op.amount);
    if (at === undefined) {
      pass.reportFailed(mission, op.opcode);
      continue;
    }
    rebuildAtLevel(world, ctx, e, at.look, at.stage, op.objectId);
  }
}

/** The look and stage of `standing`'s upgrade chain that stand at `level`: on each type of the chain the
 *  look the house takes there ({@link lookOfType}), at the stage {@link stageOfLevel} gives it. */
function lookAtLevel(
  index: ContentIndex,
  standing: LookEntry,
  level: number,
): { readonly look: LookEntry; readonly stage: number } | undefined {
  let at = buildingChainBaseOf(index, standing.typeId);
  for (let steps = 0; steps <= MAX_BUILDING_LEVEL; steps++) {
    const look = lookOfType(index.looks, standing, at);
    const stage = look === undefined ? undefined : stageOfLevel(index, look, level);
    if (look !== undefined && stage !== undefined && index.commandBuildings.has(at)) return { look, stage };
    const above = index.commandBuildings.get(at)?.upgradeTarget;
    if (above === undefined) return undefined;
    at = above;
  }
  return undefined;
}

/** Replace `e` with a finished house standing as `look` at `stage`, on the same anchor. */
function rebuildAtLevel(
  world: World,
  ctx: SystemContext,
  e: Entity,
  look: LookEntry,
  stage: number,
  missionId: number,
): void {
  const type = contentIndex(ctx.content).commandBuildings.get(look.typeId);
  if (type === undefined) return;
  const anchor = world.get(e, Position);
  const { hx, hy } = nodeOfPosition(anchor.x, anchor.y);
  const owner = ownerOf(world, e);
  // The map's hold and stock limit stay, and so does its pool while the house keeps its type: another type
  // takes its own, as an upgrade does.
  const noUpgrade = world.has(e, UpgradeLocked);
  const noStockLimit = world.has(e, UnlimitedStock);
  const hitpoints =
    look.typeId === world.get(e, Building).buildingType ? world.tryGet(e, OwnPool)?.hitpoints : undefined;
  // A larger body takes the walls and roads under it, as a finished upgrade does.
  clearUpgradeGround(world, ctx, e, look.typeId);
  removeBuildingSilently(world, ctx, e);
  assembleBuilding(world, ctx, type, look, {
    owner,
    missionId,
    x: hx,
    y: hy,
    underConstruction: false,
    stockFill: 'empty',
    stage,
    hitpoints,
    noUpgrade,
    noStockLimit,
  });
}

/** The buildable node nearest `point`, ties going to the lower node id; null when the whole band is
 *  blocked. A world with no terrain takes the point as written. */
function nearestBuildableSpot(
  world: World,
  ctx: SystemContext,
  look: LookEntry,
  point: HalfCellNode,
): HalfCellNode | null {
  const terrain = ctx.terrain;
  if (terrain === undefined) return point;
  const probe = lookPlacementProbe(world, ctx.content, terrain, look);
  let best: HalfCellNode | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  // A column step never costs less than a row step, so every node in range fits this square.
  for (let hy = point.hy - HOUSE_SEARCH_RANGE; hy <= point.hy + HOUSE_SEARCH_RANGE; hy++) {
    for (let hx = point.hx - HOUSE_SEARCH_RANGE; hx <= point.hx + HOUSE_SEARCH_RANGE; hx++) {
      const distance = hexDistance(point, { hx, hy });
      if (distance > HOUSE_SEARCH_RANGE || distance >= bestDistance) continue;
      if (!terrain.inBounds(hx, hy) || !probe.canPlace(hx, hy)) continue;
      best = { hx, hy };
      bestDistance = distance;
    }
  }
  return best;
}

export function setHouseLandscapeOverlay(
  pass: MissionPass,
  objectId: number,
  slot: number,
  active: boolean,
): void {
  if (slot < 0 || slot >= HOUSE_LANDSCAPE_OVERLAY_SLOTS) return;
  for (const entity of missionHouses(pass.world, objectId)) {
    const previous = pass.world.tryGet(entity, HouseLandscapeOverlays);
    if (previous?.slots.get(slot) === active) continue;
    if (previous === undefined) {
      pass.world.add(entity, HouseLandscapeOverlays, { slots: new Map([[slot, active]]) });
    } else {
      pass.world.mut(entity, HouseLandscapeOverlays).slots.set(slot, active);
    }
  }
}
