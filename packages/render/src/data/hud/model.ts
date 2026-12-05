import type { SignpostReachView } from '@open-northland/sim';
import { IDLE_JOB as SIM_IDLE_JOB, type WorldSnapshot } from '@open-northland/sim';
import type { PersonJobOf } from '../scene/snapshot-readers/unit-readers.js';
import { empireInventoryOf } from './inventory.js';
import { hudPeopleTotalsOf, hudTotalsOf, type PlayerHudTotals } from './totals.js';

/**
 * Turns a {@link WorldSnapshot} into a flat {@link HudModel}. Aggregates come from the read-only
 * snapshot rather than the live component stores, which `render` may never touch.
 */

/** The sim's idle sentinel, re-exported so a HUD consumer can name it without importing sim. */
export const IDLE_JOB = SIM_IDLE_JOB;

export interface JobCount {
  /** A real `JobType.typeId`, or {@link IDLE_JOB} for an unassigned adult: through a person job resolver
   *  the job of a trade at its stage and sex (the baby, child and woman jobs the consumer partitions),
   *  without one the trade. */
  readonly jobType: number;
  readonly count: number;
  /** How many of `count` carry the sim's `Female` marker, so a consumer can split adults into women
   *  and men without a second scan. */
  readonly female: number;
}

export interface StockCount {
  readonly goodType: number;
  readonly amount: number;
}

export interface HudModel {
  readonly tick: number;
  /** The `Owner.player` slot every figure below is counted for; null for nobody's model, whose figures
   *  are all zero (a spectator watching the whole map rather than one seat). */
  readonly player: number | null;
  /** Every living person the player owns, working or not, baby or adult; wildlife is not counted. */
  readonly population: number;
  /** Per-job head-counts, ascending by `jobType`. */
  readonly jobs: readonly JobCount[];
  /** Per-good totals of everything the player holds: its stores and hulls, what its people carry, and
   *  the ground heaps inside its reach; ascending by `goodType`, zero entries omitted. */
  readonly stocks: readonly StockCount[];
}

/** The people part of a {@link HudModel}: what a seat's standing reads without its stock. */
export type HudPeople = Pick<HudModel, 'population' | 'jobs'>;

const NO_PEOPLE: HudPeople = { population: 0, jobs: [] };

/** The head-counts by job, each trade's stages and sexes, each hero and each monster's species counted
 *  under the job `personJobOf` folds them into; without one, under the trade, and a monster, which holds
 *  none, under {@link IDLE_JOB}. */
function jobCounts(
  { jobs, heroes, species }: Pick<PlayerHudTotals, 'jobs' | 'heroes' | 'species'>,
  personJobOf: PersonJobOf | undefined,
): JobCount[] {
  const counts = new Map<number, { count: number; female: number }>();
  const add = (jobType: number, count: number, female: number): void => {
    if (count === 0) return;
    const held = counts.get(jobType);
    if (held === undefined) counts.set(jobType, { count, female });
    else {
      held.count += count;
      held.female += female;
    }
  };
  for (const [jobType, stages] of jobs) {
    for (const [stage, { count, female }] of stages) {
      if (personJobOf === undefined || jobType === IDLE_JOB) {
        add(jobType, count, female);
        continue;
      }
      const at = stage === 'grown' ? undefined : stage;
      add(personJobOf({ jobType, stage: at, female: true }) ?? jobType, female, female);
      add(personJobOf({ jobType, stage: at, female: false }) ?? jobType, count - female, 0);
    }
  }
  for (const [jobType, byHero] of heroes) {
    for (const [hero, { count, female }] of byHero) {
      add(personJobOf === undefined ? jobType : (personJobOf({ jobType, hero }) ?? jobType), count, female);
    }
  }
  for (const [kind, { count, female }] of species) {
    const jobType = personJobOf?.({ jobType: null, species: kind }) ?? IDLE_JOB;
    add(jobType, count, female);
  }
  return [...counts.entries()]
    .map(([jobType, { count, female }]) => ({ jobType, count, female }))
    .sort((a, b) => a.jobType - b.jobType);
}

/** `player`'s people off the maintained index alone; no stock reach is derived. Head-counts key by the
 *  job `personJobOf` folds a trade's stage and sex into. */
export function hudPeopleOf(snapshot: WorldSnapshot, player: number, personJobOf?: PersonJobOf): HudPeople {
  const people = hudPeopleTotalsOf(snapshot, player);
  return people === undefined
    ? NO_PEOPLE
    : { population: people.population, jobs: jobCounts(people, personJobOf) };
}

/** Live stock uses the sim's terrain reach. A snapshot-only caller keeps the mapless inventory estimate. */
export function buildHud(
  snapshot: WorldSnapshot,
  player: number,
  reach?: SignpostReachView | null,
  personJobOf?: PersonJobOf,
): HudModel {
  const totals = hudTotalsOf(snapshot, player);
  if (totals === undefined) return { tick: snapshot.tick, player, population: 0, jobs: [], stocks: [] };

  const jobs = jobCounts(totals, personJobOf);
  const stockTotals = new Map(totals.owned);
  for (const [goodType, amount] of totals.heapStock) {
    stockTotals.set(goodType, (stockTotals.get(goodType) ?? 0) + amount);
  }
  const stocks = stockCounts(reach === undefined ? stockTotals : empireInventoryOf(snapshot, reach));

  return { tick: snapshot.tick, player, population: totals.population, jobs, stocks };
}

/** Nobody's model at `tick`: every figure zero, so the bar shows a seatless view as empty. */
export function emptyHud(tick: number): HudModel {
  return { tick, player: null, population: 0, jobs: [], stocks: [] };
}

export function stockCounts(totals: ReadonlyMap<number, number>): StockCount[] {
  return [...totals.entries()]
    .filter(([, amount]) => amount !== 0)
    .map(([goodType, amount]) => ({ goodType, amount }))
    .sort((a, b) => a.goodType - b.goodType);
}
