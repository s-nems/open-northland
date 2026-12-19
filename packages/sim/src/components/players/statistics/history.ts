import { TICKS_PER_MINUTE } from '../../../core/loop.js';
import { type DeepReadonly, defineComponent, type Entity, type World } from '../../../ecs/world.js';
import { defineWorldSingleton } from '../../../ecs/world-singleton.js';

/** Ticks between two samples. Our rule: a minute of game time is the finest step a statistics chart draws. */
export const HISTORY_SAMPLE_TICKS = TICKS_PER_MINUTE;

/**
 * Samples a page takes before it is sealed. A sample rewrites the open page alone, and the sync digest
 * folds a written component whole, so the page bounds what a sample costs a multiplayer tick. Even, so
 * two pages merge into one.
 */
export const HISTORY_PAGE_SAMPLES = 20;
/**
 * The newest sealed pages kept at one sample per interval: 140 samples, which hold the longest fixed
 * chart range and the score's economy window before its first sample.
 */
export const HISTORY_FULL_RESOLUTION_PAGES = 7;
/**
 * Sealed pages a history holds at most. One more and two neighbours behind the full-resolution ones
 * merge into one page of every second sample: the oldest two of the finest equally spaced ones. So the
 * old samples lie evenly apart but for the newest few pages, the first sample of the game is kept for
 * good, and a whole-game chart draws between 360 and 380 points however long the game runs. Past about
 * 1350 hours of game no equally spaced pair is left: old spacing may turn uneven, the rest still holds.
 */
export const HISTORY_MAX_PAGES = 18;

/** The per-player figures a sample holds as one number each. */
export const HISTORY_TOTALS = [
  /** Grown people who are no fighters. */
  'adults',
  /** `adults` split by sex; a woman who fights counts among the soldiers, as a man does. */
  'adultMen',
  'adultWomen',
  'children',
  /** Soldiers, heroes and fighting monsters. */
  'soldiers',
  /** Grown men holding no trade. */
  'idleAdults',
  /** People living in a home. */
  'housedPeople',
  /** Families the finished homes take, and families living in them. */
  'housingFamilies',
  'housedFamilies',
  /** Finished buildings. */
  'buildings',
  /** Technologies discovered so far. */
  'technologies',
  // The ledger's counters as they stood at the sample.
  'settlersBorn',
  'humansDied',
  'soldiersDied',
  'humansKilled',
  /** Courses completed, every trade summed. */
  'settlersTrained',
  'buildingsFinished',
  'buildingsLost',
  /** An enemy player's soldiers this player's units killed, heroes and monsters left out. */
  'enemySoldiersKilled',
  /** An enemy player's standing buildings this player's units razed. */
  'enemyBuildingsRazed',
] as const;

export type HistoryTotal = (typeof HISTORY_TOTALS)[number];

/** Every total at zero, minted fresh. */
export function zeroHistoryTotals(): Record<HistoryTotal, number> {
  return Object.fromEntries(HISTORY_TOTALS.map((total) => [total, 0])) as Record<HistoryTotal, number>;
}

/** A building type's finished buildings at a sample: how many stand, and their posts with the staffed
 *  ones. A home counts families: the ones it takes as posts, the ones living in it as staffed. */
export interface BuildingTypeCount {
  standing: number;
  staffed: number;
  posts: number;
}

/** The fighters holding one weapon and armor good at a sample, with their personal fight points summed. */
export interface SoldierKitCount {
  soldiers: number;
  experience: number;
}

/** Exclusive bound of each slot's part of a kit key: two parts fill the 52 bits a number holds exactly. */
const KIT_SLOT_SPAN = 2 ** 26;
/** The kit part of an empty slot; good `n` packs as `n + 1`. */
const KIT_EMPTY_SLOT = 0;
/** The highest part, which every good past the span packs as: no content holds such an id. */
const KIT_LAST_SLOT = KIT_SLOT_SPAN - 1;

function kitPart(good: number | undefined): number {
  return good === undefined ? KIT_EMPTY_SLOT : Math.min(good + 1, KIT_LAST_SLOT);
}

/** One number naming the weapon and armor good a fighter holds, either absent. */
export function soldierKitKey(weaponGood: number | undefined, armorGood: number | undefined): number {
  return kitPart(weaponGood) * KIT_SLOT_SPAN + kitPart(armorGood);
}

/** The goods a {@link soldierKitKey} names. */
export function soldierKitOf(key: number): { weaponGood: number | undefined; armorGood: number | undefined } {
  const weapon = Math.floor(key / KIT_SLOT_SPAN);
  const armor = key % KIT_SLOT_SPAN;
  return {
    weaponGood: weapon === KIT_EMPTY_SLOT ? undefined : weapon - 1,
    armorGood: armor === KIT_EMPTY_SLOT ? undefined : armor - 1,
  };
}

/** The figures a sample keys by a number, one column per key. */
export const HISTORY_KEYED = [
  'stock',
  'worn',
  'produced',
  'consumed',
  'soldiersKilled',
  'buildingsRazed',
] as const;

export type HistoryKeyed = (typeof HISTORY_KEYED)[number];

/** What a sample records of one player. A map leaves out a key whose every figure is zero. */
export interface PlayerSample extends Readonly<Record<HistoryKeyed, ReadonlyMap<number, number>>> {
  readonly totals: Readonly<Record<HistoryTotal, number>>;
  /** Good type -> units the seat holds. */
  readonly stock: ReadonlyMap<number, number>;
  /** Good type -> units the seat's people wear or carry in an equipment slot, out of the stock until a
   *  worn-out one counts consumed: the stock and these together change by what was produced less
   *  consumed. */
  readonly worn: ReadonlyMap<number, number>;
  /** Good type -> units the ledger had counted produced and consumed. */
  readonly produced: ReadonlyMap<number, number>;
  readonly consumed: ReadonlyMap<number, number>;
  /** {@link soldierKitKey} -> an enemy player's soldiers killed holding that kit, the score's kills. */
  readonly soldiersKilled: ReadonlyMap<number, number>;
  /** Building type -> an enemy player's standing buildings razed. */
  readonly buildingsRazed: ReadonlyMap<number, number>;
  /** Building type -> its finished buildings. */
  readonly buildingTypes: ReadonlyMap<number, Readonly<BuildingTypeCount>>;
  /** {@link soldierKitKey} -> the fighters holding that kit. */
  readonly soldierKits: ReadonlyMap<number, Readonly<SoldierKitCount>>;
}

/** One figure per sample of a page, aligned with {@link HistoryPage.ticks}. */
type Column = number[];

/**
 * One player's samples as columns. A map gains a key's columns at the first sample that holds the key,
 * zero before it, so a good never held costs nothing.
 */
export interface PlayerSeries extends Record<HistoryKeyed, Map<number, Column>> {
  totals: Record<HistoryTotal, Column>;
  buildingTypes: Map<number, Record<keyof BuildingTypeCount, Column>>;
  soldierKits: Map<number, Record<keyof SoldierKitCount, Column>>;
}

/**
 * A run of samples of every player on one shared time axis. A player or a key a page does not hold
 * reads zero over it. Counters are the ledger's cumulative values, so a sample a merge keeps still holds
 * everything counted up to its tick.
 */
export interface HistoryPage {
  /** The tick of each sample, ascending. */
  ticks: number[];
  players: Map<number, PlayerSeries>;
}

/** The page samples are added to. Once a player was sampled every open page holds it, so the page also
 *  says which players the history follows. */
const openPage = defineWorldSingleton<HistoryPage>(
  'StatisticsHistory',
  'players',
  () => ({ ticks: [], players: new Map() }),
  { simOnly: true },
);

/** A full page, never sampled into again; ascending entity id is oldest first. */
const SealedPages = defineComponent<HistoryPage>('StatisticsHistoryPage', 'players', { simOnly: true });

/** The history's pages, oldest first and the open one last. */
export function historyPages(world: World): DeepReadonly<HistoryPage>[] {
  const pages = world.canonicalQuery(SealedPages).map((e) => world.get(e, SealedPages));
  pages.push(openPage.read(world));
  return pages;
}

/** Whether `player` was ever sampled. */
export function isSampledPlayer(world: World, player: number): boolean {
  return openPage.read(world).players.has(player);
}

function zeroes(length: number): Column {
  return new Array<number>(length).fill(0);
}

function emptySeries(length: number): PlayerSeries {
  const totals = {} as Record<HistoryTotal, Column>;
  for (const total of HISTORY_TOTALS) totals[total] = zeroes(length);
  return {
    totals,
    stock: new Map(),
    worn: new Map(),
    produced: new Map(),
    consumed: new Map(),
    soldiersKilled: new Map(),
    buildingsRazed: new Map(),
    buildingTypes: new Map(),
    soldierKits: new Map(),
  };
}

const BUILDING_TYPE_FIELDS = ['standing', 'staffed', 'posts'] as const;
const SOLDIER_KIT_FIELDS = ['soldiers', 'experience'] as const;

/** Add one figure per key to `columns`, each `length` long before it: zero for a key `sample` leaves
 *  out, and a zero-filled column for a key it holds first. */
function appendKeyed(
  columns: Map<number, Column>,
  sample: ReadonlyMap<number, number>,
  length: number,
): void {
  for (const [key, column] of columns) column.push(sample.get(key) ?? 0);
  for (const [key, value] of sample) {
    if (value === 0 || columns.has(key)) continue;
    const column = zeroes(length);
    column.push(value);
    columns.set(key, column);
  }
}

/** {@link appendKeyed} for records of `fields` columns. */
function appendRecords<F extends string>(
  columns: Map<number, Record<F, Column>>,
  sample: ReadonlyMap<number, Readonly<Record<F, number>>>,
  fields: readonly F[],
  length: number,
): void {
  for (const [key, record] of columns) {
    const held = sample.get(key);
    for (const field of fields) record[field].push(held?.[field] ?? 0);
  }
  for (const [key, held] of sample) {
    if (columns.has(key) || fields.every((field) => held[field] === 0)) continue;
    const record = {} as Record<F, Column>;
    for (const field of fields) {
      record[field] = zeroes(length);
      record[field].push(held[field]);
    }
    columns.set(key, record);
  }
}

const NO_SAMPLE: PlayerSample = {
  totals: zeroHistoryTotals(),
  stock: new Map(),
  worn: new Map(),
  produced: new Map(),
  consumed: new Map(),
  soldiersKilled: new Map(),
  buildingsRazed: new Map(),
  buildingTypes: new Map(),
  soldierKits: new Map(),
};

function appendPlayer(series: PlayerSeries, sample: PlayerSample, length: number): void {
  for (const total of HISTORY_TOTALS) series.totals[total].push(sample.totals[total]);
  for (const keyed of HISTORY_KEYED) appendKeyed(series[keyed], sample[keyed], length);
  appendRecords(series.buildingTypes, sample.buildingTypes, BUILDING_TYPE_FIELDS, length);
  appendRecords(series.soldierKits, sample.soldierKits, SOLDIER_KIT_FIELDS, length);
}

/** The samples `from` up to `to` of one page. */
export interface PageSlice {
  readonly page: DeepReadonly<HistoryPage>;
  readonly from: number;
  readonly to: number;
}

/** Add `source`'s figures `from` up to `to` to `column`, zeroes for a source the page does not hold. */
function extend(column: Column, source: readonly number[] | undefined, from: number, to: number): void {
  for (let i = from; i < to; i++) column.push(source?.[i] ?? 0);
}

/** {@link extend} every column of `out`, each `length` long before it, and start a zero-filled column
 *  for a key `source` holds first. */
function extendKeyed(
  out: Map<number, Column>,
  source: ReadonlyMap<number, readonly number[]> | undefined,
  length: number,
  from: number,
  to: number,
): void {
  for (const [key, column] of out) extend(column, source?.get(key), from, to);
  for (const [key, values] of source ?? []) {
    if (out.has(key)) continue;
    const column = zeroes(length);
    extend(column, values, from, to);
    out.set(key, column);
  }
}

/** {@link extendKeyed} for records of `fields` columns. */
function extendRecords<F extends string>(
  out: Map<number, Record<F, Column>>,
  source: ReadonlyMap<number, Readonly<Record<F, readonly number[]>>> | undefined,
  fields: readonly F[],
  length: number,
  from: number,
  to: number,
): void {
  for (const [key, record] of out) {
    const held = source?.get(key);
    for (const field of fields) extend(record[field], held?.[field], from, to);
  }
  for (const [key, held] of source ?? []) {
    if (out.has(key)) continue;
    const record = {} as Record<F, Column>;
    for (const field of fields) {
      record[field] = zeroes(length);
      extend(record[field], held[field], from, to);
    }
    out.set(key, record);
  }
}

/** `player`'s samples over `slices` as one detached series, in the slices' order. */
export function joinPlayerSeries(slices: readonly PageSlice[], player: number): PlayerSeries {
  const out = emptySeries(0);
  let length = 0;
  for (const { page, from, to } of slices) {
    const series = page.players.get(player);
    for (const total of HISTORY_TOTALS) extend(out.totals[total], series?.totals[total], from, to);
    for (const keyed of HISTORY_KEYED) extendKeyed(out[keyed], series?.[keyed], length, from, to);
    extendRecords(out.buildingTypes, series?.buildingTypes, BUILDING_TYPE_FIELDS, length, from, to);
    extendRecords(out.soldierKits, series?.soldierKits, SOLDIER_KIT_FIELDS, length, from, to);
    length += to - from;
  }
  return out;
}

/** The earlier sample of each pair of `column`, so the first one always stays. */
function earlierOfPairs(column: readonly number[]): Column {
  return column.filter((_, i) => i % 2 === 0);
}

function mapColumns(series: PlayerSeries, map: (column: Column) => Column): void {
  for (const total of HISTORY_TOTALS) series.totals[total] = map(series.totals[total]);
  for (const keyed of HISTORY_KEYED) {
    const columns = series[keyed];
    for (const [key, column] of columns) columns.set(key, map(column));
  }
  for (const record of series.buildingTypes.values()) {
    for (const field of BUILDING_TYPE_FIELDS) record[field] = map(record[field]);
  }
  for (const record of series.soldierKits.values()) {
    for (const field of SOLDIER_KIT_FIELDS) record[field] = map(record[field]);
  }
}

/** Make `page` the merge of itself and the page `later` that follows it: every second sample of the two. */
function mergePages(page: HistoryPage, later: DeepReadonly<HistoryPage>): void {
  const slices: PageSlice[] = [
    { page, from: 0, to: page.ticks.length },
    { page: later, from: 0, to: later.ticks.length },
  ];
  const players = new Map<number, PlayerSeries>();
  for (const player of [...page.players.keys(), ...later.players.keys()]) {
    if (players.has(player)) continue;
    const series = joinPlayerSeries(slices, player);
    mapColumns(series, earlierOfPairs);
    players.set(player, series);
  }
  page.ticks = earlierOfPairs([...page.ticks, ...later.ticks]);
  page.players = players;
}

/** Ticks from a page's first sample to its last. Sealed pages hold as many samples each, so the span
 *  orders them by how far apart their samples lie. */
function pageSpan(page: DeepReadonly<HistoryPage>): number {
  return (page.ticks.at(-1) ?? 0) - (page.ticks[0] ?? 0);
}

/**
 * The two neighbours of `pages`, oldest first, to merge next: the oldest pair of the finest equally
 * spaced pages, so merged pages keep one spacing each. Without such a pair, the pair whose coarser page
 * is the finest. Undefined for fewer than two pages.
 */
function nextMerge(world: World, pages: readonly Entity[]): readonly [Entity, Entity] | undefined {
  let pair: readonly [Entity, Entity] | undefined;
  let pairEven = false;
  let pairSpan = Number.POSITIVE_INFINITY;
  let earlier: Entity | undefined;
  let earlierSpan = 0;
  for (const page of pages) {
    const span = pageSpan(world.get(page, SealedPages));
    const even = span === earlierSpan;
    const coarser = Math.max(earlierSpan, span);
    if (earlier !== undefined && (even === pairEven ? coarser < pairSpan : even)) {
      pair = [earlier, page];
      pairEven = even;
      pairSpan = coarser;
    }
    earlier = page;
    earlierSpan = span;
  }
  return pair;
}

/** Seal the full open page and start an empty one for the same players; past {@link HISTORY_MAX_PAGES}
 *  one pair of the pages behind the full-resolution ones merges, so a seal rewrites one old page. */
function sealOpenPage(world: World): void {
  openPage.write(world, (page) => {
    world.add(world.create(), SealedPages, { ticks: page.ticks, players: page.players });
    const followed = [...page.players.keys()];
    page.ticks = [];
    page.players = new Map(followed.map((player) => [player, emptySeries(0)]));
  });
  const sealed = world.canonicalQuery(SealedPages);
  if (sealed.length <= HISTORY_MAX_PAGES) return;
  const pair = nextMerge(world, sealed.slice(0, sealed.length - HISTORY_FULL_RESOLUTION_PAGES));
  if (pair === undefined) return;
  const [earlier, later] = pair;
  mergePages(world.mut(earlier, SealedPages), world.get(later, SealedPages));
  world.destroy(later);
}

/**
 * Record `samples`, one per player, as the sample of `tick`. A player the history follows and `samples`
 * leaves out records zeroes. Nothing is written while no player was ever sampled.
 */
export function appendHistorySamples(
  world: World,
  tick: number,
  samples: ReadonlyMap<number, PlayerSample>,
): void {
  if (samples.size === 0 && openPage.read(world).players.size === 0) return;
  let full = false;
  openPage.write(world, (page) => {
    const length = page.ticks.length;
    for (const player of samples.keys()) {
      if (!page.players.has(player)) page.players.set(player, emptySeries(length));
    }
    for (const [player, series] of page.players) {
      appendPlayer(series, samples.get(player) ?? NO_SAMPLE, length);
    }
    page.ticks.push(tick);
    full = page.ticks.length >= HISTORY_PAGE_SAMPLES;
  });
  if (full) sealOpenPage(world);
}
