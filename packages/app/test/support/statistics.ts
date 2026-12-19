import type { ContentSet } from '@open-northland/data';
import { components, type PlayerCombatSummary, type PlayerHistoryView } from '@open-northland/sim';
import type { SeatStatistics } from '../../src/hud/statistics/reads.js';
import type { SeatPerson } from '../../src/hud/statistics/seat-people.js';
import type { StatisticsTabDeps } from '../../src/hud/statistics/tab.js';

/** Nobody of any kind. */
export function noPeople(): PlayerCombatSummary['losses'] {
  return { civilian: new Map(), soldier: new Map(), hero: new Map(), monster: new Map() };
}

/** A war with nothing counted but `parts`. */
export function combatSummary(parts: Partial<PlayerCombatSummary> = {}): PlayerCombatSummary {
  return {
    player: 0,
    kills: new Map(),
    friendlyKills: new Map(),
    losses: noPeople(),
    lossesByKiller: new Map(),
    buildingsRazed: new Map(),
    buildingsLost: new Map(),
    soldiersTrained: 0,
    deaths: { combat: 0, starvation: 0, drowned: 0, other: 0 },
    enemySoldiersKilled: [],
    enemyBuildingsRazed: new Map(),
    ...parts,
  };
}

/** A history sampled at `ticks` with every total zero but `totals`. */
export function historyOf(
  ticks: readonly number[],
  totals: Partial<Record<components.HistoryTotal, readonly number[]>> = {},
): PlayerHistoryView {
  const all = {} as Record<components.HistoryTotal, readonly number[]>;
  for (const total of components.HISTORY_TOTALS) all[total] = totals[total] ?? ticks.map(() => 0);
  return {
    player: 0,
    ticks,
    totals: all,
    stock: new Map(),
    worn: new Map(),
    produced: new Map(),
    consumed: new Map(),
    buildingTypes: new Map(),
    soldierKits: [],
    soldiersKilled: [],
    buildingsRazed: new Map(),
  };
}

/** Seat 0's statistics from the game's start with nothing counted but `parts`. */
export function seatStatistics(parts: Partial<SeatStatistics> = {}): SeatStatistics {
  return {
    seat: 0,
    fromTick: 0,
    ledger: {
      humansDied: 0,
      soldiersDied: 0,
      humansKilled: 0,
      settlersBorn: 0,
      settlersTrained: new Map(),
      buildingsFinished: 0,
      goodsProduced: new Map(),
      goodsConsumed: new Map(),
      goodsTradedIn: new Map(),
      goodsTradedOut: new Map(),
      goodsSharedIn: new Map(),
      goodsSharedOut: new Map(),
    },
    history: historyOf([]),
    score: [],
    deaths: [],
    combat: combatSummary(),
    ...parts,
  };
}

/** A person of the seat with nothing held and a home. */
export function seatPerson(id: number, parts: Partial<SeatPerson> = {}): SeatPerson {
  return {
    id,
    kind: 'worker',
    monster: false,
    female: false,
    jobType: null,
    housed: true,
    held: [],
    fightPct: null,
    ...parts,
  };
}

/** A tab's deps over `content` with names made of ids, no buildings and no people but `parts`. */
export function tabDeps(content: ContentSet, parts: Partial<StatisticsTabDeps> = {}): StatisticsTabDeps {
  return {
    naming: {
      jobLabel: (job) => `job ${job}`,
      goodLabel: (good) => `good ${good}`,
      buildingLabel: (type) => `building ${type}`,
      goodIdOf: () => undefined,
    },
    content,
    buildings: { states: () => [], counts: () => new Map(), staffing: () => [], version: () => 0 },
    tick: () => 0,
    peopleIn: () => 0,
    liveStock: () => new Map(),
    people: () => [],
    buildingsReport: () => Promise.resolve(null),
    showTab: () => undefined,
    pickRange: () => undefined,
    select: () => undefined,
    seats: { name: (player) => `Seat ${player}`, colour: () => 0 },
    peaceEnd: () => null,
    centreOn: () => undefined,
    deadName: (entry) => `#${entry.settler}`,
    cue: () => undefined,
    ...parts,
  };
}
