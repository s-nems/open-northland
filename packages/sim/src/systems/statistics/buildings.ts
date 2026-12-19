import {
  Building,
  BuildingOutput,
  type BuildingOutputData,
  OUTPUT_WINDOW_MINUTES,
  outputWindowStart,
  outputWithin,
  Upgrading,
} from '../../components/index.js';
import { ONE } from '../../core/fixed.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import { ownedBuildings } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { shelfBlockedOutputs } from '../economy/production/cycles.js';
import { refillsOwnStock } from '../stores/index.js';
import { buildingStaffing } from './census.js';

/** A site going up, a finished building re-opened as a site for its next tier, or a finished one. */
export type BuildingStage = 'site' | 'upgrading' | 'standing';

/** Why a standing workplace makes nothing, when its state already says: no worker bound to any of its
 *  posts of a house that needs one (a self-filling house refills without), or full shelves stopping
 *  every product it has the inputs for. */
export type BuildingIdleHint = 'unstaffed' | 'outputFull';

/** One good a building produced. */
export interface BuildingGoodOutput {
  readonly goodType: number;
  /** Units over each window of {@link PlayerBuildingsView.windows}, in its order. */
  readonly recent: readonly number[];
  /** Units since the building's record began. */
  readonly total: number;
  /** Units since it last became standing over each window, in the order of {@link recent}: its current
   *  tier's alone. */
  readonly recentSinceStanding: readonly number[];
  readonly totalSinceStanding: number;
}

export interface BuildingReport {
  readonly entity: Entity;
  readonly buildingType: number;
  readonly stage: BuildingStage;
  /** The tick it was first finished, 0 for one standing from the start; null for a site never finished. */
  readonly finishedTick: number | null;
  /** The tick it last became standing, its latest upgrade's finish or else its finish; null for a site
   *  never finished. */
  readonly standingSince: number | null;
  /** A self-filling house: it refills its own stock with no worker, so its output follows how much is
   *  drawn from it. */
  readonly refills: boolean;
  /** As the history's building-type census counts them: bound workers over posts, or for a finished home
   *  (`home`) families living in it over families it takes. */
  readonly staffed: number;
  readonly posts: number;
  readonly home: boolean;
  readonly idle: BuildingIdleHint | null;
  /** Ascending good type; empty for a building that never produced. */
  readonly output: readonly BuildingGoodOutput[];
}

/** A trailing window the recent output is summed over: `minutes` whole and the bucket still filling, so it
 *  starts at `fromTick`. A building finished later produced over a shorter span. */
export interface OutputWindow {
  readonly minutes: number;
  readonly fromTick: number;
}

export interface PlayerBuildingsView {
  readonly player: number;
  readonly tick: number;
  readonly windows: readonly OutputWindow[];
  /** Every building the player owns, sites included, ascending entity id. */
  readonly buildings: readonly BuildingReport[];
}

function stageOf(world: World, e: Entity, built: number): BuildingStage {
  if (built >= ONE) return 'standing';
  return world.has(e, Upgrading) ? 'upgrading' : 'site';
}

function idleHintOf(
  world: World,
  ctx: SystemContext,
  e: Entity,
  staffed: number,
  posts: number,
  refills: boolean,
): BuildingIdleHint | null {
  if (posts > 0 && staffed === 0 && !refills) return 'unstaffed';
  return shelfBlockedOutputs(world, ctx, e).length > 0 ? 'outputFull' : null;
}

function outputOf(record: DeepReadonly<BuildingOutputData>, tick: number): BuildingGoodOutput[] {
  return record.goods.map((good) => {
    const recent = OUTPUT_WINDOW_MINUTES.map((minutes) => outputWithin(record, good, tick, minutes));
    const totalSinceStanding = good.total - good.beforeStanding;
    return {
      goodType: good.goodType,
      recent,
      total: good.total,
      // A window that starts by the standing tick holds all the current tier made; a later one only it.
      recentSinceStanding: OUTPUT_WINDOW_MINUTES.map((minutes, at) =>
        outputWindowStart(tick, minutes) <= record.standingSince ? totalSinceStanding : (recent[at] ?? 0),
      ),
      totalSinceStanding,
    };
  });
}

/**
 * `player`'s buildings at `tick` with what each produced. Walks the player's building roster once, so it
 * costs the player's buildings and the goods they made; a reader calls it on demand, never per tick.
 */
export function playerBuildings(
  world: World,
  ctx: SystemContext,
  player: number,
  tick: number,
): PlayerBuildingsView {
  const postsByType = new Map<number, number>();
  const buildings: BuildingReport[] = [];
  for (const e of ownedBuildings(world, player)) {
    const building = world.get(e, Building);
    const stage = stageOf(world, e, building.built);
    const { staffed, posts, home } = buildingStaffing(world, ctx, e, building.buildingType, postsByType);
    const record = world.tryGet(e, BuildingOutput);
    const refills = refillsOwnStock(world, ctx, e);
    buildings.push({
      entity: e,
      buildingType: building.buildingType,
      stage,
      finishedTick: stage === 'site' ? null : (record?.finishedTick ?? 0),
      standingSince: stage === 'site' ? null : (record?.standingSince ?? 0),
      refills,
      staffed,
      posts,
      home,
      idle: stage === 'standing' && !home ? idleHintOf(world, ctx, e, staffed, posts, refills) : null,
      output: record === undefined ? [] : outputOf(record, tick),
    });
  }
  return {
    player,
    tick,
    windows: OUTPUT_WINDOW_MINUTES.map((minutes) => ({
      minutes,
      fromTick: outputWindowStart(tick, minutes),
    })),
    buildings,
  };
}
