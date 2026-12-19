import type { ContentSet } from '@open-northland/data';
import { HISTORY_SAMPLE_TICKS } from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import { type PlayerHistoryView, playerHistory, sampleTickAtOrBefore } from '../player-history.js';
import {
  ADULT_POINTS,
  BUILDING_HITPOINTS_PER_POINT,
  CHILD_POINTS,
  ECONOMY_UNIT_POINTS,
  ECONOMY_WINDOW_SAMPLES,
  TECHNOLOGY_POINTS,
} from './tuning.js';
import { KIT_POINT_TENTHS, type ScoreWeights, scoreWeights } from './weights.js';

/** One sample's score in whole points; `total` is the sum of the three parts. */
export interface ScoreSample {
  readonly tick: number;
  /** Living fighters by kit and experience, enemy soldiers killed by kit, enemy buildings razed. */
  readonly military: number;
  /** What was produced over the {@link ECONOMY_WINDOW_SAMPLES} before the sample, each unit by its own
   *  step's labour. */
  readonly economy: number;
  /** Grown civilians, children, standing buildings weighed by how full their posts are, technologies. */
  readonly settlement: number;
  readonly total: number;
}

/** The ticks the economy part looks back over. */
export const ECONOMY_WINDOW_TICKS = ECONOMY_WINDOW_SAMPLES * HISTORY_SAMPLE_TICKS;

const PERCENT = 100;
/** The military part sums kit tenths times experience percent: a point in those units. */
const MILITARY_UNITS_PER_POINT = KIT_POINT_TENTHS * PERCENT;

type Series = readonly number[];

function at(series: Series | undefined, index: number): number {
  return index < 0 ? 0 : (series?.[index] ?? 0);
}

function militaryAt(weights: ScoreWeights, history: PlayerHistoryView, i: number): number {
  let units = 0;
  for (const kit of history.soldierKits) {
    const soldiers = at(kit.soldiers, i);
    if (soldiers === 0) continue;
    const meanPoints = Math.floor(at(kit.experience, i) / soldiers);
    units +=
      soldiers *
      weights.kitTenths(kit.weaponGood, kit.armorGood) *
      weights.experiencePct(kit.weaponGood, meanPoints);
  }
  for (const kit of history.soldiersKilled) {
    units += at(kit.killed, i) * weights.kitTenths(kit.weaponGood, kit.armorGood) * PERCENT;
  }
  let hitpoints = 0;
  for (const [type, razed] of history.buildingsRazed) {
    hitpoints += at(razed, i) * weights.buildingHitpoints(type);
  }
  return Math.floor(units / MILITARY_UNITS_PER_POINT) + Math.floor(hitpoints / BUILDING_HITPOINTS_PER_POINT);
}

/**
 * What was produced from sample `from` to sample `i`, brought to the window's length when the two lie
 * farther apart. `from` -1 is the game's start, where every counter is zero.
 */
function economyAt(weights: ScoreWeights, history: PlayerHistoryView, i: number, from: number): number {
  let labour = 0;
  for (const [good, produced] of history.produced) {
    const units = at(produced, i) - at(produced, from);
    if (units > 0) labour += units * weights.goodLabourPct(good);
  }
  const span = at(history.ticks, i) - at(history.ticks, from);
  const points = labour * ECONOMY_UNIT_POINTS;
  return Math.floor(
    span > ECONOMY_WINDOW_TICKS ? (points * ECONOMY_WINDOW_TICKS) / (PERCENT * span) : points / PERCENT,
  );
}

function settlementAt(weights: ScoreWeights, history: PlayerHistoryView, i: number): number {
  const { totals } = history;
  let hitpoints = 0;
  for (const [type, count] of history.buildingTypes) {
    const standing = at(count.standing, i);
    if (standing === 0) continue;
    const posts = at(count.posts, i);
    const pool = weights.buildingHitpoints(type) * standing;
    hitpoints += posts > 0 ? Math.floor((pool * Math.min(at(count.staffed, i), posts)) / posts) : pool;
  }
  return (
    ADULT_POINTS * at(totals.adults, i) +
    CHILD_POINTS * at(totals.children, i) +
    TECHNOLOGY_POINTS * at(totals.technologies, i) +
    Math.floor(hitpoints / BUILDING_HITPOINTS_PER_POINT)
  );
}

/** The sample `i`'s economy window starts at: the latest one at least {@link ECONOMY_WINDOW_TICKS}
 *  before it, -1 for a window that reaches the game's start, else the view's first sample. */
function windowStart(ticks: readonly number[], i: number, latestOldEnough: number): number {
  if (latestOldEnough >= 0) return latestOldEnough;
  return at(ticks, i) <= ECONOMY_WINDOW_TICKS ? -1 : 0;
}

/**
 * The score of every sample of `history`. Never saved or hashed, and no part of the match's outcome; a
 * match's damage and hitpoint rules weigh nothing in it. A view that starts after the game's start holds
 * no sample old enough for its first ones, whose economy part then counts from the view's first sample
 * and reads low, so a view that should score them right reaches a window further back.
 */
export function scoreSeries(content: ContentSet, history: PlayerHistoryView): ScoreSample[] {
  const weights = scoreWeights(content);
  const samples: ScoreSample[] = [];
  let oldEnough = -1;
  for (let i = 0; i < history.ticks.length; i++) {
    const tick = at(history.ticks, i);
    while (oldEnough + 1 < i && at(history.ticks, oldEnough + 1) <= tick - ECONOMY_WINDOW_TICKS) oldEnough++;
    const military = militaryAt(weights, history, i);
    const economy = economyAt(weights, history, i, windowStart(history.ticks, i, oldEnough));
    const settlement = settlementAt(weights, history, i);
    samples.push({ tick, military, economy, settlement, total: military + economy + settlement });
  }
  return samples;
}

/** `player`'s score at each sample from `fromTick` to `toTick`, both inclusive, headless. */
export function playerScore(
  world: World,
  content: ContentSet,
  player: number,
  fromTick = 0,
  toTick = Number.POSITIVE_INFINITY,
): ScoreSample[] {
  const windowFrom = sampleTickAtOrBefore(world, fromTick - ECONOMY_WINDOW_TICKS);
  const history = playerHistory(world, player, windowFrom, toTick);
  return scoreSeries(content, history).filter((sample) => sample.tick >= fromTick);
}
