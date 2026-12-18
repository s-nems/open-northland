import type { ContentSet } from '@open-northland/data';
import { HISTORY_SAMPLE_TICKS } from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import { type PlayerHistoryView, playerHistory } from '../player-history.js';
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

/** `from` is the sample the window starts at, -1 for the game's start where every counter is zero. */
function economyAt(weights: ScoreWeights, history: PlayerHistoryView, i: number, from: number): number {
  let labour = 0;
  for (const [good, produced] of history.produced) {
    const units = at(produced, i) - at(produced, from);
    if (units > 0) labour += units * weights.goodLabourPct(good);
  }
  return Math.floor((labour * ECONOMY_UNIT_POINTS) / PERCENT);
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

/**
 * The score of every sample of `history`. Never saved or hashed, and no part of the match's outcome; a
 * match's damage and hitpoint rules weigh nothing in it. The economy part of a sample reads the latest
 * sample at least {@link ECONOMY_WINDOW_TICKS} before it, or the game's start when the view holds none
 * that old, so a view that should score its first samples right reaches a window further back.
 */
export function scoreSeries(content: ContentSet, history: PlayerHistoryView): ScoreSample[] {
  const weights = scoreWeights(content);
  const samples: ScoreSample[] = [];
  let from = -1;
  for (let i = 0; i < history.ticks.length; i++) {
    const tick = history.ticks[i] as number;
    while (from + 1 < i && (history.ticks[from + 1] as number) <= tick - ECONOMY_WINDOW_TICKS) from++;
    const military = militaryAt(weights, history, i);
    const economy = economyAt(weights, history, i, from);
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
  const history = playerHistory(world, player, Math.max(0, fromTick - ECONOMY_WINDOW_TICKS), toTick);
  return scoreSeries(content, history).filter((sample) => sample.tick >= fromTick);
}
