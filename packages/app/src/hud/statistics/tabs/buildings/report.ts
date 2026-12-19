import { BUILDING_KIND, type ContentSet } from '@open-northland/data';
import {
  type BuildingIdleHint,
  type BuildingReport,
  type BuildingStage,
  type PlayerBuildingsView,
  TICKS_PER_MINUTE,
} from '@open-northland/sim';
import type { StatisticsRange } from '../../reads.js';

/** Game minutes a building works after it last became standing before its output is judged against its
 *  siblings': a few production cycles, so a new or just upgraded building is not called weak. */
export const YOUNG_MINUTES = 10;
/** Game minutes a span must reach before a rate is read over it, so one early unit is not a high rate. */
export const RATE_LEAST_MINUTES = 1;
/** A building making less than this share of its best judged sibling's rate falls clearly below it. */
export const BELOW_BEST_SHARE = 0.6;
/** Units the best sibling made over the range before any sibling is judged, so one unit's gap early in a
 *  range is not read as a weak building. */
export const BELOW_LEAST_UNITS = 3;

/** The kinds in the list's default order, production first; a vehicle being built on its yard is no
 *  building to the player and stays off the list. */
const KIND_ORDER: readonly string[] = [
  BUILDING_KIND.workplace,
  BUILDING_KIND.home,
  BUILDING_KIND.storage,
  BUILDING_KIND.training,
  BUILDING_KIND.tower,
  BUILDING_KIND.wonder,
];
const UNLISTED_KINDS: ReadonlySet<string> = new Set([BUILDING_KIND.vehicle]);

/** One good made over a span. */
export interface GoodRate {
  readonly goodType: number;
  readonly units: number;
  /** Units per minute over the span; null while it is shorter than {@link RATE_LEAST_MINUTES}. */
  readonly rate: number | null;
}

/** Why a building is marked: its idle hint, or a rate clearly below its siblings'. */
export type BuildingWarning = BuildingIdleHint | 'below';

export interface BuildingMember {
  readonly id: number;
  readonly stage: BuildingStage;
  readonly staffed: number;
  readonly posts: number;
  /** It refills its own stock with no worker, so neither its staff nor its rate says how it works. */
  readonly refills: boolean;
  /** Units per minute since it last became standing, within the range, every good summed: how well it
   *  works. Null for a site, an upgrade going up, or a span too short to read. */
  readonly rate: number | null;
  /** The most units made first. */
  readonly goods: readonly GoodRate[];
  /** Standing again under {@link YOUNG_MINUTES} ago: its rate stands, but it is not judged. */
  readonly young: boolean;
  /** Its rate as a share of the best judged sibling's, 0..1; null when nothing is compared. */
  readonly share: number | null;
  readonly warning: BuildingWarning | null;
}

export interface BuildingGroup {
  readonly type: number;
  /** The content's kind, such as `workplace`; null for a type the content does not know. */
  readonly kind: string | null;
  /** Finished buildings, those being upgraded included: they still stand. */
  readonly standing: number;
  readonly upgrading: number;
  /** Sites never finished. */
  readonly sites: number;
  /** Over the finished buildings that need hands: bound workers over posts, or for homes families over
   *  the families they take. */
  readonly staffed: number;
  readonly posts: number;
  readonly home: boolean;
  /** Every finished building refills its own stock. */
  readonly refills: boolean;
  /** Whether the type makes goods, by its content or by what its buildings made. */
  readonly produces: boolean;
  /** Units its buildings made in the range per minute of the range; null while the range is too short to
   *  read. The range ends at the read's tick, the economy's at its last sample, so the two differ a little. */
  readonly rate: number | null;
  readonly goods: readonly GoodRate[];
  /** Finished first, then sites, each ascending by id. */
  readonly members: readonly BuildingMember[];
  /** Members by warning. */
  readonly warnings: ReadonlyMap<BuildingWarning, number>;
}

/** Where the range starts and which of the read's windows sums it; `at` is null for the whole game. Null
 *  for a range the read has no window of. */
interface RangeRead {
  readonly fromTick: number;
  readonly at: number | null;
}

function rangeRead(view: PlayerBuildingsView, range: StatisticsRange): RangeRead | null {
  if (range === null) return { fromTick: 0, at: null };
  const at = view.windows.findIndex((window) => window.minutes === range);
  const window = view.windows[at];
  return window === undefined ? null : { fromTick: window.fromTick, at };
}

function perMinute(units: number, ticks: number): number | null {
  return ticks < RATE_LEAST_MINUTES * TICKS_PER_MINUTE ? null : (units * TICKS_PER_MINUTE) / ticks;
}

type Output = BuildingReport['output'][number];

/** Each good's units over `ticks` with its rate, the most made first; goods with no units left out. */
function goodRates(units: ReadonlyMap<number, number>, ticks: number): GoodRate[] {
  return [...units]
    .filter(([, count]) => count > 0)
    .map(([goodType, count]) => ({ goodType, units: count, rate: perMinute(count, ticks) }))
    .sort((a, b) => b.units - a.units || a.goodType - b.goodType);
}

function sumRates(goods: readonly GoodRate[]): number | null {
  let sum = 0;
  for (const good of goods) {
    if (good.rate === null) return null;
    sum += good.rate;
  }
  return sum;
}

/** What a finished building made since it last became standing, within the range, and over how long. */
function memberOutput(report: BuildingReport, view: PlayerBuildingsView, read: RangeRead) {
  if (report.stage !== 'standing' || report.standingSince === null) return null;
  const ticks = view.tick - Math.max(read.fromTick, report.standingSince);
  const units = new Map(
    report.output.map((output: Output) => [
      output.goodType,
      read.at === null ? output.totalSinceStanding : (output.recentSinceStanding[read.at] ?? 0),
    ]),
  );
  return goodRates(units, ticks);
}

const unitsOf = (goods: readonly GoodRate[]): number => goods.reduce((sum, good) => sum + good.units, 0);

/** One type's members, judged against each other: a finished, not young workplace that needs hands is
 *  below when its rate falls under {@link BELOW_BEST_SHARE} of the best one's and the best made
 *  {@link BELOW_LEAST_UNITS}. */
function membersOf(
  reports: readonly BuildingReport[],
  view: PlayerBuildingsView,
  read: RangeRead | null,
): BuildingMember[] {
  const youngFrom = view.tick - YOUNG_MINUTES * TICKS_PER_MINUTE;
  const members = reports.map((report) => {
    const goods = read === null ? null : memberOutput(report, view, read);
    const rate = goods === null ? null : sumRates(goods);
    const young = report.standingSince !== null && report.standingSince > youngFrom;
    const judged = rate !== null && !young && !report.home && !report.refills && report.stage === 'standing';
    return { report, goods: goods ?? [], rate, young, judged };
  });
  const judged = members.filter((member) => member.judged);
  const best = judged.reduce<(typeof members)[number] | null>(
    (top, member) => (top === null || (member.rate ?? 0) > (top.rate ?? 0) ? member : top),
    null,
  );
  const bestRate = best?.rate ?? 0;
  const compares = best !== null && bestRate > 0 && judged.length > 1;
  const weighs = compares && unitsOf(best.goods) >= BELOW_LEAST_UNITS;
  return members.map(({ report, goods, rate, young, judged: isJudged }) => {
    const share = compares && isJudged && rate !== null ? Math.min(1, rate / bestRate) : null;
    const below = weighs && share !== null && share < BELOW_BEST_SHARE;
    return {
      id: report.entity,
      stage: report.stage,
      staffed: report.staffed,
      posts: report.posts,
      refills: report.refills,
      rate,
      goods,
      young,
      share,
      warning: report.idle ?? (below ? 'below' : null),
    };
  });
}

/** What the type's buildings made in the range, over the range's whole span. */
function groupOutput(reports: readonly BuildingReport[], view: PlayerBuildingsView, read: RangeRead | null) {
  if (read === null) return { goods: [], rate: null };
  const units = new Map<number, number>();
  for (const report of reports) {
    for (const output of report.output) {
      const made = read.at === null ? output.total : (output.recent[read.at] ?? 0);
      units.set(output.goodType, (units.get(output.goodType) ?? 0) + made);
    }
  }
  const ticks = view.tick - read.fromTick;
  const goods = goodRates(units, ticks);
  return { goods, rate: goods.length === 0 ? perMinute(0, ticks) : sumRates(goods) };
}

const stageRank = (stage: BuildingStage): number => (stage === 'site' ? 1 : 0);

/** The seat's buildings by type over the range, in the list's default order: by kind, production first,
 *  then by type. */
export function buildingGroups(
  view: PlayerBuildingsView,
  range: StatisticsRange,
  content: Pick<ContentSet, 'buildings'>,
): BuildingGroup[] {
  const kinds = new Map(content.buildings.map((building) => [building.typeId, building]));
  const read = rangeRead(view, range);
  const byType = new Map<number, BuildingReport[]>();
  for (const report of view.buildings) {
    const kind = kinds.get(report.buildingType)?.kind;
    if (kind !== undefined && UNLISTED_KINDS.has(kind)) continue;
    const list = byType.get(report.buildingType);
    if (list === undefined) byType.set(report.buildingType, [report]);
    else list.push(report);
  }
  const groups = [...byType].map(([type, reports]): BuildingGroup => {
    const sorted = [...reports].sort(
      (a, b) => stageRank(a.stage) - stageRank(b.stage) || a.entity - b.entity,
    );
    const members = membersOf(sorted, view, read);
    const finished = sorted.filter((report) => report.stage === 'standing');
    const staffedOnes = finished.filter((report) => !report.refills);
    const warnings = new Map<BuildingWarning, number>();
    for (const member of members) {
      if (member.warning !== null) warnings.set(member.warning, (warnings.get(member.warning) ?? 0) + 1);
    }
    const def = kinds.get(type);
    const sites = sorted.filter((report) => report.stage === 'site').length;
    return {
      type,
      kind: def?.kind ?? null,
      standing: sorted.length - sites,
      upgrading: sorted.filter((report) => report.stage === 'upgrading').length,
      sites,
      staffed: staffedOnes.reduce((sum, report) => sum + report.staffed, 0),
      posts: staffedOnes.reduce((sum, report) => sum + report.posts, 0),
      home: sorted.some((report) => report.home) || def?.kind === BUILDING_KIND.home,
      refills: finished.length > 0 && staffedOnes.length === 0,
      produces: (def?.produces.length ?? 0) > 0 || sorted.some((report) => report.output.length > 0),
      ...groupOutput(sorted, view, read),
      members,
      warnings,
    };
  });
  return groups.sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.type - b.type);
}

/** A kind's place in the default order; an unknown kind last. */
export function kindRank(kind: string | null): number {
  const at = kind === null ? -1 : KIND_ORDER.indexOf(kind);
  return at < 0 ? KIND_ORDER.length : at;
}

/** Whether a group opens onto its buildings: two or more with something of their own to tell, a staff,
 *  a family, an output, or a site to find on the map. */
export function groupOpens(group: BuildingGroup): boolean {
  return group.members.length > 1 && (group.posts > 0 || group.home || group.produces || group.sites > 0);
}

/** A table line: a type's group, or one of its buildings under its open group. */
export type BuildingLine =
  | { readonly line: 'group'; readonly key: string; readonly group: BuildingGroup; readonly open: boolean }
  | {
      readonly line: 'member';
      readonly key: string;
      readonly group: BuildingGroup;
      readonly member: BuildingMember;
      /** Its place among its group's buildings, from one. */
      readonly ordinal: number;
    };

/** The key of a type's group line. */
export const groupLineKey = (type: number): string => `t${type}`;

/** Each group's line, followed by its buildings' lines while its type is in `open` and it opens. */
export function buildingLines(groups: readonly BuildingGroup[], open: ReadonlySet<number>): BuildingLine[] {
  const lines: BuildingLine[] = [];
  for (const group of groups) {
    const shown = groupOpens(group) && open.has(group.type);
    lines.push({ line: 'group', key: groupLineKey(group.type), group, open: shown });
    if (!shown) continue;
    for (const [index, member] of group.members.entries()) {
      lines.push({ line: 'member', key: `b${member.id}`, group, member, ordinal: index + 1 });
    }
  }
  return lines;
}
