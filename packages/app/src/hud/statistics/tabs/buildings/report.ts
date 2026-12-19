import { BUILDING_KIND, type ContentSet } from '@open-northland/data';
import {
  type BuildingIdleHint,
  type BuildingReport,
  type BuildingStage,
  type PlayerBuildingsView,
  TICKS_PER_MINUTE,
} from '@open-northland/sim';
import type { StatisticsRange } from '../../reads.js';

/** Game minutes a finished building works before its output is judged against its siblings': a few
 *  production cycles, so a new building is not called weak. */
export const YOUNG_MINUTES = 10;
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

/** One good a building made over the range. */
export interface GoodRate {
  readonly goodType: number;
  readonly units: number;
  /** Units per minute over the building's span in the range. */
  readonly rate: number;
}

/** Why a building is marked: its idle hint, or a rate clearly below its siblings'. */
export type BuildingWarning = BuildingIdleHint | 'below';

export interface BuildingMember {
  readonly id: number;
  readonly stage: BuildingStage;
  readonly staffed: number;
  readonly posts: number;
  /** Units per minute over the range, every good summed; null for a site or a building not yet finished
   *  before now. */
  readonly rate: number | null;
  /** The most units made first. */
  readonly goods: readonly GoodRate[];
  /** Finished under {@link YOUNG_MINUTES} ago: its rate stands, but it is not judged. */
  readonly young: boolean;
  /** Its rate as a share of the best judged sibling's, 0..1; null when nothing is compared. */
  readonly share: number | null;
  readonly warning: BuildingWarning | null;
}

export interface BuildingGroup {
  readonly type: number;
  /** The content's kind, such as `workplace`; null for a type the content does not know. */
  readonly kind: string | null;
  /** Finished buildings, and sites and upgrades going up. */
  readonly standing: number;
  readonly sites: number;
  /** Over the finished buildings: bound workers over posts, or for homes families over the families
   *  they take. */
  readonly staffed: number;
  readonly posts: number;
  readonly home: boolean;
  /** Whether the type makes goods, by its content or by what its buildings made. */
  readonly produces: boolean;
  /** Every finished member's rate summed; null while none has one. */
  readonly rate: number | null;
  readonly goods: readonly GoodRate[];
  /** Finished first, then sites, each ascending by id. */
  readonly members: readonly BuildingMember[];
  /** Members by warning. */
  readonly warnings: ReadonlyMap<BuildingWarning, number>;
}

/** The units a report made over the range and the ticks it made them in, or null for none. */
function outputSpan(
  report: BuildingReport,
  view: PlayerBuildingsView,
  range: StatisticsRange,
): { readonly ticks: number; readonly units: (output: BuildingReport['output'][number]) => number } | null {
  if (report.finishedTick === null || report.stage === 'site') return null;
  if (range === null) {
    return { ticks: view.tick - report.finishedTick, units: (output) => output.total };
  }
  const at = view.windows.findIndex((window) => window.minutes === range);
  const window = view.windows[at];
  if (window === undefined) return null;
  return {
    ticks: view.tick - Math.max(window.fromTick, report.finishedTick),
    units: (output) => output.recent[at] ?? 0,
  };
}

function goodRates(
  report: BuildingReport,
  view: PlayerBuildingsView,
  range: StatisticsRange,
): GoodRate[] | null {
  const span = outputSpan(report, view, range);
  if (span === null || span.ticks <= 0) return null;
  const minutes = span.ticks / TICKS_PER_MINUTE;
  return report.output
    .map((output) => {
      const units = span.units(output);
      return { goodType: output.goodType, units, rate: units / minutes };
    })
    .filter((good) => good.units > 0)
    .sort((a, b) => b.units - a.units || a.goodType - b.goodType);
}

function sumGoods(lists: readonly (readonly GoodRate[])[]): GoodRate[] {
  const byGood = new Map<number, { units: number; rate: number }>();
  for (const list of lists) {
    for (const good of list) {
      const sum = byGood.get(good.goodType) ?? { units: 0, rate: 0 };
      byGood.set(good.goodType, { units: sum.units + good.units, rate: sum.rate + good.rate });
    }
  }
  return [...byGood]
    .map(([goodType, sum]) => ({ goodType, ...sum }))
    .sort((a, b) => b.units - a.units || a.goodType - b.goodType);
}

const unitsOf = (goods: readonly GoodRate[]): number => goods.reduce((sum, good) => sum + good.units, 0);

/** One type's members, judged against each other: a finished, not young workplace is below when its rate
 *  falls under {@link BELOW_BEST_SHARE} of the best one's and the best made {@link BELOW_LEAST_UNITS}. */
function membersOf(
  reports: readonly BuildingReport[],
  view: PlayerBuildingsView,
  range: StatisticsRange,
): BuildingMember[] {
  const youngFrom = view.tick - YOUNG_MINUTES * TICKS_PER_MINUTE;
  const read = reports.map((report) => {
    const goods = goodRates(report, view, range);
    const rate = goods === null ? null : goods.reduce((sum, good) => sum + good.rate, 0);
    const young = report.finishedTick !== null && report.finishedTick > youngFrom;
    const judged = rate !== null && !young && !report.home && report.stage === 'standing';
    return { report, goods: goods ?? [], rate, young, judged };
  });
  const judged = read.filter((member) => member.judged);
  const best = judged.reduce<(typeof read)[number] | null>(
    (top, member) => (top === null || (member.rate ?? 0) > (top.rate ?? 0) ? member : top),
    null,
  );
  const bestRate = best?.rate ?? 0;
  const compares = best !== null && bestRate > 0 && judged.length > 1;
  const weighs = compares && unitsOf(best.goods) >= BELOW_LEAST_UNITS;
  return read.map(({ report, goods, rate, young, judged: isJudged }) => {
    const share = compares && rate !== null && !young ? Math.min(1, rate / bestRate) : null;
    const below = weighs && isJudged && share !== null && share < BELOW_BEST_SHARE;
    return {
      id: report.entity,
      stage: report.stage,
      staffed: report.staffed,
      posts: report.posts,
      rate,
      goods,
      young,
      share,
      warning: report.idle ?? (below ? 'below' : null),
    };
  });
}

const stageRank = (stage: BuildingStage): number => (stage === 'standing' ? 0 : 1);

/** The seat's buildings by type over the range, in the list's default order: by kind, production first,
 *  then by type. */
export function buildingGroups(
  view: PlayerBuildingsView,
  range: StatisticsRange,
  content: Pick<ContentSet, 'buildings'>,
): BuildingGroup[] {
  const kinds = new Map(content.buildings.map((building) => [building.typeId, building]));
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
    const members = membersOf(sorted, view, range);
    const finished = sorted.filter((report) => report.stage === 'standing');
    const rated = members.filter((member) => member.rate !== null);
    const warnings = new Map<BuildingWarning, number>();
    for (const member of members) {
      if (member.warning !== null) warnings.set(member.warning, (warnings.get(member.warning) ?? 0) + 1);
    }
    const def = kinds.get(type);
    return {
      type,
      kind: def?.kind ?? null,
      standing: finished.length,
      sites: sorted.length - finished.length,
      staffed: finished.reduce((sum, report) => sum + report.staffed, 0),
      posts: finished.reduce((sum, report) => sum + report.posts, 0),
      home: sorted.some((report) => report.home) || def?.kind === BUILDING_KIND.home,
      produces: (def?.produces.length ?? 0) > 0 || sorted.some((report) => report.output.length > 0),
      rate: rated.length === 0 ? null : rated.reduce((sum, member) => sum + (member.rate ?? 0), 0),
      goods: sumGoods(members.map((member) => member.goods)),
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

/** Each group's line, followed by its buildings' lines while its type is in `open` and it opens. */
export function buildingLines(groups: readonly BuildingGroup[], open: ReadonlySet<number>): BuildingLine[] {
  const lines: BuildingLine[] = [];
  for (const group of groups) {
    const shown = groupOpens(group) && open.has(group.type);
    lines.push({ line: 'group', key: `t${group.type}`, group, open: shown });
    if (!shown) continue;
    for (const [index, member] of group.members.entries()) {
      lines.push({ line: 'member', key: `b${member.id}`, group, member, ordinal: index + 1 });
    }
  }
  return lines;
}
