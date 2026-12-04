import { components as simComponents, type WorldSnapshot } from '@open-northland/sim';
import type { FogGhost, GhostSource } from '../../fog/index.js';
import { isVisible, ONE, tileToScreen, type Viewport } from '../../projection/index.js';
import { type ElevationField, terrainLiftAt } from '../../terrain/index.js';
import { drawPassOf, spriteDepth } from '../depth.js';
import { type MutableDrawItem, type MutableSpriteDrawItem, newDrawItem } from '../draw-item.js';
import type { InHouseOverlay } from '../in-house.js';
import { BOW_LAUNCH, projectileArc } from '../projectiles/arc.js';
import { type LaunchContext, shotLookOf } from '../projectiles/launch.js';
import { SIGNPOST_BOARD_FRAMES, signpostBoardSteps, signpostBoards } from '../signpost-boards.js';
import {
  assignStaticFields,
  type BuildingArtOf,
  copyStaticFields,
  readAtomicClipTicks,
  readAtomicDuration,
  readAtomicElapsed,
  readBehaviourGhost,
  readBehaviourGlow,
  readBerryBushGfxIndex,
  readBerryBushLevel,
  readCarrying,
  readEngaged,
  readEquipmentArmorGood,
  readEquipmentWeaponGood,
  readFacing,
  readFrost,
  readFrozenPose,
  readJobType,
  readOwnerPlayer,
  readProducing,
  readProjectileAim,
  readProjectileMunition,
  readProjectileOrigin,
  readProjectileSiege,
  readScriptedLook,
  readSettlerTribe,
  readUpgradePct,
  readUpgradeTypeId,
  readVisualScale,
} from '../snapshot-readers/index.js';
import type { DrawList } from './draw-list.js';
import { anchorTileBox } from './entity-source.js';

const { FROST_FULL } = simComponents;

export function assignSettlerFields(
  item: MutableDrawItem,
  components: Readonly<Record<string, unknown>>,
  actingAtomic: number | null,
  targetFacing: number | undefined,
  tick: number,
): void {
  if (actingAtomic !== null) {
    item.atomicId = actingAtomic;
    // The clock only rides with the atomic: a stale `CurrentAtomic` must not leave an orphan elapsed.
    const elapsed = readAtomicElapsed(components, tick);
    if (elapsed !== null) item.elapsed = elapsed;
    const duration = readAtomicDuration(components);
    if (duration !== null) item.atomicDuration = duration;
    const clipTicks = readAtomicClipTicks(components);
    if (clipTicks !== null) item.atomicClipTicks = clipTicks;
    const pose = readFrozenPose(components);
    if (pose !== null) {
      item.clipStart = tick - (elapsed ?? 0) - pose.elapsed;
      item.elapsed = pose.elapsed;
      if (pose.atomicId !== undefined) item.atomicId = pose.atomicId;
      if (pose.duration !== undefined) item.atomicDuration = pose.duration;
      if (pose.clipTicks !== undefined) item.atomicClipTicks = pose.clipTicks;
      item.frost = FROST_FULL;
    }
  }
  const frost = item.frost === undefined ? readFrost(components) : null;
  if (frost !== null) {
    item.frost = frost.amount;
    item.frostTick = frost.tick;
  }
  if (readEngaged(components)) item.engaged = true;
  if ('AnimalRunning' in components) item.running = true;
  // Target facing wins over the walk heading, so a stale path can't leave a mid-swing settler
  // chopping at empty air.
  const facing = targetFacing ?? readFacing(components);
  if (facing !== undefined) item.facing = facing;
  const carrying = readCarrying(components);
  if (carrying !== null) {
    item.carrying = true;
    if (carrying.goodType !== undefined) item.carryGood = carrying.goodType;
  }
  const jobType = readJobType(components);
  if (jobType !== undefined) item.jobType = jobType;
  const tribe = readSettlerTribe(components);
  if (tribe !== undefined) item.tribe = tribe;
  const weaponGood = readEquipmentWeaponGood(components);
  if (weaponGood !== undefined) item.weaponGood = weaponGood;
  const armorGood = readEquipmentArmorGood(components);
  if (armorGood !== undefined) item.armorGood = armorGood;
  const player = readOwnerPlayer(components);
  if (player !== undefined) item.player = player;
  // Only a born-young settler carries `Age`, which is what separates the age-class `jobType` ids 1..4
  // from colliding synthetic adult ids.
  if ('Age' in components) item.young = true;
  if (readBehaviourGlow(components)) item.glow = true;
  if (readBehaviourGhost(components)) item.translucent = true;
  const visualScale = readVisualScale(components);
  if (visualScale !== undefined) item.visualScale = visualScale;
  if ('Female' in components) item.female = true;
  const scriptedLook = readScriptedLook(components);
  if (scriptedLook !== undefined) item.scriptedLook = scriptedLook;
}

export function assignBuildingFields(
  item: MutableDrawItem,
  components: Readonly<Record<string, unknown>>,
  buildingArt: BuildingArtOf | undefined,
): void {
  assignStaticFields(item, 'building', components, buildingArt);
  const upgradePct = readUpgradePct(components);
  if (upgradePct !== undefined) item.upgradePct = upgradePct;
  const upgradeTypeId = readUpgradeTypeId(components);
  if (upgradeTypeId !== undefined) item.upgradeTypeId = upgradeTypeId;
  if (readProducing(components)) item.working = true;
}

/** A bush's `level` is 2 when fruited and 1 when bare; `gfxIndex` picks its species record. */
export function assignBerryBushFields(
  item: MutableDrawItem,
  components: Readonly<Record<string, unknown>>,
): void {
  const gfxIndex = readBerryBushGfxIndex(components);
  if (gfxIndex !== undefined) item.gfxIndex = gfxIndex;
  const level = readBerryBushLevel(components);
  if (level !== undefined) item.level = level;
}

export function assignStockpileFields(
  item: MutableDrawItem,
  components: Readonly<Record<string, unknown>>,
  isFlag: boolean,
): void {
  assignStaticFields(item, 'stockpile', components);
  if (isFlag) item.isFlag = true;
}

/**
 * The extra items one entity emits beside its own (a signpost's boards, the effects a craft stages) ride
 * synthetic negative refs, unique per (owner, slot) for a slot below this stride, so a pooled extra never
 * collides with a real entity id or with another owner's extras. Sized by the widest family, the boards.
 */
const EXTRA_ITEM_SLOTS = SIGNPOST_BOARD_FRAMES + 1;

export function extraItemRef(owner: number, slot: number): number {
  return -(owner * EXTRA_ITEM_SLOTS + slot + 1);
}

/**
 * Append one direction-board item per connected in-range neighbour, sharing the post's feet anchor.
 * Boards bypass the caller's shared push site, so their owner colour is mapped here.
 */
export function pushSignpostItems(
  list: DrawList,
  liveRefs: Set<number>,
  snapshot: WorldSnapshot,
  item: MutableSpriteDrawItem,
  components: Readonly<Record<string, unknown>>,
  tileX: number,
  tileY: number,
  lift: number,
  playerColourOf: ((player: number) => number) | undefined,
): void {
  const postPlayer = readOwnerPlayer(components);
  if (postPlayer !== undefined) item.player = postPlayer;
  for (const bucket of signpostBoards(snapshot, components)) {
    const boardRef = extraItemRef(item.ref, bucket);
    liveRefs.add(boardRef);
    const board = newDrawItem(
      'signpost',
      boardRef,
      item.x,
      item.y,
      spriteDepth(tileX, tileY, 'signpost', 'sorted', signpostBoardSteps(bucket)),
      'idle',
    );
    board.boardIndex = bucket;
    if (postPlayer !== undefined) {
      board.player = playerColourOf === undefined ? postPlayer : playerColourOf(postPlayer);
    }
    if (lift !== 0) board.lift = lift;
    list.push(board);
  }
}

/**
 * Append the looping landscape effects an entity stages this moment (a worker's craft program, a home's
 * holy fire), each at its own offset from `anchor`, the screen point of the building they belong to, and
 * depth-sorted on that building's tile like their owner. The synthetic refs belong to `owner`; a list
 * beyond the ref stride's slots stages only the first ones, and the extracted programs stage at most two.
 */
export function pushEffectItems(
  list: DrawList,
  liveRefs: Set<number>,
  owner: MutableSpriteDrawItem,
  overlays: readonly InHouseOverlay[],
  anchor: { x: number; y: number },
  tileX: number,
  tileY: number,
): void {
  for (let slot = 0; slot < overlays.length && slot < EXTRA_ITEM_SLOTS; slot++) {
    const overlay = overlays[slot];
    if (overlay === undefined) continue;
    const ref = extraItemRef(owner.ref, slot);
    liveRefs.add(ref);
    const fx = newDrawItem(
      'craftfx',
      ref,
      anchor.x + overlay.dx,
      anchor.y + overlay.dy,
      spriteDepth(tileX, tileY, 'craftfx'),
      'idle',
    );
    fx.fxName = overlay.name;
    fx.sortY = anchor.y;
    if (owner.lift !== undefined) fx.lift = owner.lift;
    list.push(fx);
  }
}

/**
 * Put projectile `ref` on its stable projected release chord from where it leaves, point it along the arc,
 * and return its ballistic height in screen px.
 */
export function assignProjectileArc(
  item: MutableDrawItem,
  ref: number,
  components: Readonly<Record<string, unknown>>,
  current: { x: number; y: number },
  launch: LaunchContext,
): number {
  const to = readProjectileAim(components);
  if (to === null) return 0;
  const raw = readProjectileOrigin(components);
  const aim = { x: to.x / ONE, y: to.y / ONE };
  const origin = raw === null ? null : { x: raw.x / ONE, y: raw.y / ONE };
  const look = origin === null ? undefined : shotLookOf(launch, ref, components, origin, aim);
  const arc = projectileArc(current, aim, origin, look?.launch ?? BOW_LAUNCH);
  item.x = arc.x;
  item.y = arc.y;
  item.rotation = arc.rotation;
  if (look?.shape !== undefined) item.shotShape = look.shape;
  const munition = readProjectileMunition(components);
  if (munition !== null) item.munition = munition;
  if (readProjectileSiege(components)) item.siege = true;
  return arc.lift;
}

/** Reused query output, emptied around each build so it holds no ghost past it. */
const ghostCandidates: FogGhost[] = [];

/**
 * Append the viewer's remembered statics under `viewport` (every one without it), each projected with
 * the same anchor, lift, depth formula and team colour as a live static so it occludes and reads the
 * same at the fog boundary. A ghost whose ref `drawnLive` holds is skipped: its entity is already on
 * screen in sight.
 */
export function pushGhostItems(
  list: DrawList,
  ghosts: GhostSource,
  viewport: Viewport | undefined,
  elevation: ElevationField | undefined,
  drawnLive: ReadonlySet<number> | undefined,
  playerColourOf: ((player: number) => number) | undefined,
): void {
  ghostCandidates.length = 0;
  ghosts.within(viewport === undefined ? undefined : anchorTileBox(viewport), ghostCandidates);
  for (const g of ghostCandidates) {
    if (drawnLive?.has(g.ref) === true) continue;
    const screen = tileToScreen(g.tileX, g.tileY);
    if (viewport !== undefined && !isVisible(viewport, screen.x, screen.y)) continue;
    const lift = terrainLiftAt(elevation, g.tileX, g.tileY);
    const item = newDrawItem(g.kind, g.ref, screen.x + (g.shiftX ?? 0), screen.y, 0, 'idle');
    item.ghost = true;
    copyStaticFields(item, g);
    item.depth = spriteDepth(g.tileX, g.tileY, g.kind, drawPassOf(item));
    if (playerColourOf !== undefined && item.player !== undefined) item.player = playerColourOf(item.player);
    if (lift !== 0) item.lift = lift;
    list.push(item);
  }
  ghostCandidates.length = 0;
}
