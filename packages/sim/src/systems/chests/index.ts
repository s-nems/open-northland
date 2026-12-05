import type { ChestKind, ContentSet } from '@open-northland/data';
import {
  addPaper,
  Chest,
  discoverTechnology,
  LandscapeResource,
  OpenedChest,
  Owner,
  type Paper,
  Position,
  playerPlacementTribes,
  Settler,
} from '../../components/index.js';
import { assertNever } from '../../core/brand.js';
import { contentIndex } from '../../core/content-index.js';
import { eventAt } from '../../core/events.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, positionOfNode, stepHex } from '../../nav/halfcell.js';
import type { SystemContext } from '../context.js';
import { scatterSpilledStock } from '../economy/goods-spill.js';
import { stampResourceFootprintData, unstampResourceFootprint } from '../footprint/index.js';
import { isHeroJob } from '../readviews/index.js';
import { spawnAnimalHerd, spawnSettler } from '../spawn/index.js';
import { createVehicle } from '../vehicles/create.js';
import { resolveChestReward } from './contents.js';
import { chestFootprint, chestRecord, openedChestRecord } from './footprint.js';

export { CHEST_CONTENTS, type ChestReward, resolveChestReward } from './contents.js';
export { setPaperRule } from './paper-ban.js';

/** The open-chest action id (`logicdefines.inc` `MAP_MOVEABLES_ATOMIC_ACTION_TYPE_OPEN_CHEST 91`), the clip
 *  the original starts when its human reaches the chest. */
export const OPEN_CHEST_ATOMIC_ID = 91;

export interface ChestSpec {
  readonly kind: ChestKind;
  /** The chest type, the map's `lmlv` value on the placement. */
  readonly contents: number;
  /** Half-cell lattice coords. */
  readonly x: number;
  readonly y: number;
  /** The `[GfxLandscape]` record the map placed; omitted for a scene spawn, which takes the kind's first. */
  readonly gfxIndex?: number;
  /** The authored or scripted landscape placement this entity replaces. */
  readonly landscapeId?: number;
}

/** Assemble a closed chest: its position, contents, the record it draws by, and the blocking footprint
 *  that record declares. */
export function createChest(world: World, content: ContentSet, spec: ChestSpec): Entity {
  const record = chestRecord(content, spec.kind, spec.gfxIndex);
  const e = world.create();
  world.add(e, Position, positionOfNode(spec.x, spec.y));
  world.add(e, Chest, {
    kind: spec.kind,
    contents: spec.contents,
    ...(record !== undefined ? { gfxIndex: record.index } : {}),
  });
  if (spec.landscapeId !== undefined) world.add(e, LandscapeResource, { id: spec.landscapeId });
  stampResourceFootprintData(world, e, chestFootprint(record), content);
  return e;
}

/**
 * Whether a settler of `jobType` may open a `kind` chest: a wooden chest takes
 * any adult trade, a magical one only the druid or a hero. Adulthood is the caller's `Age` check.
 */
export function jobCanOpenChest(content: ContentSet, jobType: number | null, kind: ChestKind): boolean {
  if (kind === 'wooden') return true;
  return isHeroJob(content, jobType) || (jobType !== null && contentIndex(content).druidJobs.has(jobType));
}

/**
 * Hand a chest's contents out to `opener`'s player and leave its inert open visual behind. Goods heap on
 * the ground beside the chest, never on it, a paper enters the player's list (raising `paperFound`), settlers
 * stand up for the opener's player and home nation, animals spawn as a herd there, and a vehicle
 * stands on the chest's node for the opener's player and tribe. A chest already open whiffs.
 */
export function openChest(world: World, ctx: SystemContext, opener: Entity, chest: Entity): void {
  if (!world.isAlive(chest) || !world.has(chest, Chest)) return;
  const owner = world.tryGet(opener, Owner);
  if (owner === undefined) return;
  const player = owner.player;
  const closed = world.get(chest, Chest);
  const { kind, contents } = closed;
  const p = world.get(chest, Position);
  const at = eventAt(p.x, p.y);
  const reward = resolveChestReward(ctx.content, kind, contents);
  // Goods land while the chest still blocks its cells, so no heap covers the open chest.
  if (reward.kind === 'goods') {
    const start = stepHex(at, reward.spillFrom);
    const from = positionOfNode(start.hx, start.hy);
    scatterSpilledStock(world, ctx, {
      x: from.x,
      y: from.y,
      goods: [{ goodType: reward.goodType, amount: reward.amount }],
    });
  }

  unstampResourceFootprint(world, chest);
  const openRecord = openedChestRecord(ctx.content, kind, closed.gfxIndex);
  world.remove(chest, Chest);
  world.add(chest, OpenedChest, {
    ...(openRecord?.index !== undefined
      ? { gfxIndex: openRecord.index }
      : closed.gfxIndex !== undefined
        ? { gfxIndex: closed.gfxIndex }
        : {}),
  });
  ctx.events.emit({ kind: 'chestOpened', chest, chestKind: kind, player, at });

  switch (reward.kind) {
    case 'goods':
      return;
    case 'paper':
      grantPaper(world, ctx, player, reward.paper, chest, at);
      return;
    case 'workshop': {
      const tribe = rewardTribe(world, opener, player);
      grantPaper(world, ctx, player, reward.paper, chest, at);
      unlockWorkshopProduction(world, player, tribe, reward.jobType, reward.goodTypes);
      standUpSettlers(world, ctx, player, tribe, { jobType: reward.jobType }, 1, at);
      return;
    }
    case 'settlers': {
      const tribe = rewardTribe(world, opener, player);
      standUpSettlers(world, ctx, player, tribe, reward, reward.count, at);
      return;
    }
    case 'animals':
      spawnAnimalHerd(world, ctx, {
        kind: 'spawnAnimalHerd',
        tribe: reward.tribe,
        x: at.hx,
        y: at.hy,
        count: reward.count,
      });
      return;
    case 'vehicle':
      createVehicle(world, ctx, {
        vehicleType: reward.vehicleType,
        tribe: world.get(opener, Settler).tribe,
        owner: player,
        x: at.hx,
        y: at.hy,
      });
      return;
    case 'nothing':
      return;
    default:
      assertNever(reward);
  }
}

// Home nation wins over a visiting hero's tribe; rosterless scenes use the opener's tribe.
function rewardTribe(world: World, opener: Entity, player: number): number {
  return playerPlacementTribes(world, player)?.[0] ?? world.get(opener, Settler).tribe;
}

/** Each workshop reward permanently enables its producing trade and named products for the
 * recipient's nation. */
function unlockWorkshopProduction(
  world: World,
  player: number,
  tribe: number,
  jobType: number,
  goodTypes: readonly number[],
): void {
  discoverTechnology(world, player, tribe, 'job', jobType);
  for (const goodType of goodTypes) discoverTechnology(world, player, tribe, 'good', goodType);
}

/** Add `paper` to `player`'s list and announce it; a full list drops the paper silently. */
function grantPaper(
  world: World,
  ctx: SystemContext,
  player: number,
  paper: Paper,
  chest: Entity,
  at: HalfCellNode,
): void {
  if (!addPaper(world, player, paper)) return;
  ctx.events.emit({ kind: 'paperFound', player, paper: { ...paper }, chest, at });
}

/** Spawn `count` settlers of `who`'s trade, a soldier with his weapon good, at the chest through the
 *  ordinary spawn seam, so each is pushed off blocked ground, flagged like any recruit and announced as
 *  born. They are of the opening seat's people. */
function standUpSettlers(
  world: World,
  ctx: SystemContext,
  player: number,
  tribe: number,
  who: { readonly jobType: number; readonly weaponGood?: number; readonly female?: true },
  count: number,
  at: HalfCellNode,
): void {
  const weapon = who.weaponGood === undefined ? {} : { equipment: { weapon: { goodType: who.weaponGood } } };
  const sex = who.female === true ? { female: true } : {};
  for (let i = 0; i < count; i++) {
    spawnSettler(world, ctx, {
      kind: 'spawnSettler',
      jobType: who.jobType,
      ...weapon,
      ...sex,
      x: at.hx,
      y: at.hy,
      tribe,
      membership: 'seat',
      owner: player,
    });
  }
}
