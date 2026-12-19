import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ContentSet } from '@open-northland/data';
import {
  type BuildingReport,
  components,
  ECONOMY_WINDOW_TICKS,
  goodRates,
  type PlayerHistoryView,
  playerCombat,
  playerDeathLog,
  playerHistory,
  type Simulation,
  scoreSeries,
  TICKS_PER_MINUTE,
  type World,
} from '@open-northland/sim';
import type {
  PlayerStatsReport,
  SeatBuildingOutput,
  SeatBuildings,
  SeatCheckpoint,
  SeatExchange,
  SeatGoodStat,
  SeatWar,
} from '../report/index.js';

const { HISTORY_TOTALS, OUTPUT_BUCKET_MINUTES } = components;
/** A building standing a shorter time has too few units for a rate: one bucket of its recent output. */
const RATED_AFTER_TICKS = OUTPUT_BUCKET_MINUTES * TICKS_PER_MINUTE;

/** The label a checkpoint at the run's end prints under. */
const END_LABEL = 'end';
const NO_GOOD = 'none';

/** Content ids by type id, so a report names goods and buildings the way the data does. */
interface Names {
  good(typeId: number | undefined): string;
  building(typeId: number): string;
}

function namesOf(content: ContentSet): Names {
  const goods = new Map(content.goods.map((good) => [good.typeId, good.id]));
  const buildings = new Map(content.buildings.map((building) => [building.typeId, building.id]));
  return {
    good: (typeId) => (typeId === undefined ? NO_GOOD : (goods.get(typeId) ?? `good ${typeId}`)),
    building: (typeId) => buildings.get(typeId) ?? `building ${typeId}`,
  };
}

function last(series: readonly number[] | undefined): number {
  return series?.at(-1) ?? 0;
}

function goodsOf(history: PlayerHistoryView, names: Names): SeatGoodStat[] {
  const goods = new Set([...history.produced.keys(), ...history.consumed.keys(), ...history.stock.keys()]);
  const stats: (SeatGoodStat & { readonly typeId: number })[] = [];
  for (const typeId of goods) {
    const rates = goodRates(history, typeId, ECONOMY_WINDOW_TICKS);
    if (rates === null) continue;
    stats.push({
      typeId,
      good: names.good(typeId),
      produced: last(history.produced.get(typeId)),
      consumed: last(history.consumed.get(typeId)),
      producedPerMinute: rates.producedPerMinute,
      consumedPerMinute: rates.consumedPerMinute,
      stock: rates.stock,
    });
  }
  stats.sort((a, b) => b.producedPerMinute - a.producedPerMinute || a.typeId - b.typeId);
  return stats.map(({ typeId: _typeId, ...stat }) => stat);
}

/** `seat` at its latest sample up to `tick`, or null before its first one. */
function seatCheckpoint(
  world: World,
  content: ContentSet,
  names: Names,
  seat: number,
  tick: number,
): SeatCheckpoint | null {
  // From the start, so the rates and the economy score of the last sample read their whole window.
  const history = playerHistory(world, seat, 0, tick);
  const sampleTick = history.ticks.at(-1);
  const score = scoreSeries(content, history).at(-1);
  if (sampleTick === undefined || score === undefined) return null;
  return {
    seat,
    tick: sampleTick,
    totals: Object.fromEntries(HISTORY_TOTALS.map((total) => [total, last(history.totals[total])])),
    score: {
      military: score.military,
      economy: score.economy,
      settlement: score.settlement,
      total: score.total,
    },
    soldiers: history.soldierKits.flatMap((kit) => {
      const soldiers = last(kit.soldiers);
      if (soldiers === 0) return [];
      return [
        {
          weapon: names.good(kit.weaponGood),
          armor: names.good(kit.armorGood),
          soldiers,
          meanFightPoints: Math.floor(last(kit.experience) / soldiers),
        },
      ];
    }),
    buildings: [...history.buildingTypes]
      .filter(([, count]) => last(count.standing) > 0)
      .sort(([a], [b]) => a - b)
      .map(([type, count]) => ({
        type: names.building(type),
        standing: last(count.standing),
        staffed: last(count.staffed),
        posts: last(count.posts),
      })),
    goods: goodsOf(history, names),
  };
}

function namedCounts(
  counts: ReadonlyMap<number, number>,
  name: (typeId: number) => string,
): Record<string, number> {
  return Object.fromEntries([...counts].sort(([a], [b]) => a - b).map(([typeId, n]) => [name(typeId), n]));
}

function seatWar(world: World, names: Names, seat: number): SeatWar {
  const war = playerCombat(world, seat);
  const killed: Record<string, number> = {};
  for (const byKind of war.kills.values()) {
    for (const [kind, kits] of Object.entries(byKind)) {
      for (const n of kits.values()) killed[kind] = (killed[kind] ?? 0) + n;
    }
  }
  return {
    seat,
    deaths: { ...war.deaths },
    killed,
    razed: namedCounts(war.enemyBuildingsRazed, names.building),
    lost: namedCounts(war.buildingsLost, names.building),
  };
}

function seatExchange(sim: Simulation, names: Names, seat: number): SeatExchange {
  const ledger = sim.playerLedger(seat);
  return {
    seat,
    tradedIn: namedCounts(ledger.goodsTradedIn, names.good),
    tradedOut: namedCounts(ledger.goodsTradedOut, names.good),
    sharedIn: namedCounts(ledger.goodsSharedIn, names.good),
    sharedOut: namedCounts(ledger.goodsSharedOut, names.good),
  };
}

/** Units a standing building made per game minute since it last became standing, every good summed: its
 *  current tier's output over that tier's time. Null for one under upgrade or standing too short a time. */
function buildingRate(building: BuildingReport, tick: number): number | null {
  if (building.stage !== 'standing' || building.standingSince === null) return null;
  const standing = tick - building.standingSince;
  if (standing < RATED_AFTER_TICKS) return null;
  let units = 0;
  for (const good of building.output) units += good.totalSinceStanding;
  return (units * TICKS_PER_MINUTE) / standing;
}

function seatBuildings(sim: Simulation, names: Names, seat: number): SeatBuildings {
  const byType = new Map<number, BuildingReport[]>();
  for (const building of sim.playerBuildings(seat).buildings) {
    if (building.stage === 'site') continue;
    const held = byType.get(building.buildingType);
    if (held === undefined) byType.set(building.buildingType, [building]);
    else held.push(building);
  }
  const types: SeatBuildingOutput[] = [];
  for (const [type, buildings] of [...byType].sort(([a], [b]) => a - b)) {
    if (buildings.every((building) => building.output.length === 0)) continue;
    const rates = buildings.flatMap((building) => buildingRate(building, sim.tick) ?? []);
    types.push({
      type: names.building(type),
      standing: buildings.length,
      unstaffed: buildings.filter((building) => building.idle === 'unstaffed').length,
      outputFull: buildings.filter((building) => building.idle === 'outputFull').length,
      rated: rates.length,
      perMinute:
        rates.length === 0
          ? null
          : {
              min: Math.min(...rates),
              mean: rates.reduce((sum, rate) => sum + rate, 0) / rates.length,
              max: Math.max(...rates),
            },
    });
  }
  return { seat, types };
}

/**
 * `seats`' statistics at each of `minutes` (game minutes, ascending) and at the sim's current tick, read
 * off the history the sim samples once a game minute. Read after the measured run, so it times nothing.
 */
export function collectPlayerStats(
  sim: Simulation,
  seats: readonly number[],
  minutes: readonly number[],
): PlayerStatsReport {
  const names = namesOf(sim.content);
  const at = (tick: number): SeatCheckpoint[] =>
    seats.flatMap((seat) => seatCheckpoint(sim.world, sim.content, names, seat, tick) ?? []);
  return {
    rateWindowMinutes: ECONOMY_WINDOW_TICKS / TICKS_PER_MINUTE,
    checkpoints: [
      ...minutes.map((minute) => ({ label: `${minute} min`, seats: at(minute * TICKS_PER_MINUTE) })),
      { label: END_LABEL, seats: at(sim.tick) },
    ],
    war: seats.map((seat) => seatWar(sim.world, names, seat)),
    exchange: seats.map((seat) => seatExchange(sim, names, seat)),
    buildings: seats.map((seat) => seatBuildings(sim, names, seat)),
  };
}

/** A map as an object of its entries, so `JSON.stringify` keeps it. */
function withPlainMaps(_key: string, value: unknown): unknown {
  return value instanceof Map ? Object.fromEntries(value) : value;
}

/** Write each seat's whole history, score per sample, ledger, death log and war to
 *  `<dir>/seat-<n>.json`; returns the paths. */
export function dumpPlayerHistories(sim: Simulation, seats: readonly number[], dir: string): string[] {
  mkdirSync(dir, { recursive: true });
  return seats.map((seat) => {
    const history = playerHistory(sim.world, seat);
    const path = join(dir, `seat-${seat}.json`);
    const dump = {
      seat,
      history,
      score: scoreSeries(sim.content, history),
      ledger: sim.playerLedger(seat),
      deaths: playerDeathLog(sim.world, seat),
      war: playerCombat(sim.world, seat),
    };
    writeFileSync(path, JSON.stringify(dump, withPlainMaps));
    return path;
  });
}
