import { compareLabels, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setHidden, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { BUTTON_TRACK, roundButtonCell } from '../../round-cell.js';
import type { StatisticsNaming } from '../../tab.js';
import { formatRate, NO_FIGURE } from '../economy/format.js';
import {
  type BuildingGroup,
  type BuildingLine,
  type GoodRate,
  groupOpens,
  kindRank,
  YOUNG_MINUTES,
} from './report.js';

export const DEFAULT_BUILDINGS_SORT: GridSort = { column: 'name', descending: false };

/** Design px of a product's icon, and how many of a line's products show before the rest go to the
 *  tooltip. */
const GOOD_ICON_PX = 18;
const GOODS_SHOWN = 3;
/** Design px of the table's width under which the products' icons are left out; their rates stay in the
 *  rate's tooltip. */
const GOODS_COLLAPSE_BELOW = 560;

/** The row classes: a group that opens, shut or open, and a building under it, young or weak. */
export const BUILDING_ROW_CLASS = {
  group: 'on-stats-bldg__group',
  open: 'on-stats-bldg__group--open',
  member: 'on-stats-bldg__member',
} as const;

/** A table line with the words its cells and sorts read. */
export interface BuildingView {
  readonly line: BuildingLine;
  /** The type's name; a building under its group adds its place among them. */
  readonly name: string;
  /** The group's name, which every line of the group sorts by. */
  readonly groupName: string;
}

export interface BuildingsTableDeps {
  readonly naming: StatisticsNaming;
  readonly onActivate: (view: BuildingView, event: MouseEvent | KeyboardEvent) => void;
  readonly onExpand: (view: BuildingView) => void;
}

const warningCount = (group: BuildingGroup): number =>
  [...group.warnings.values()].reduce((sum, count) => sum + count, 0);

/** Compare two lines by their groups, so a group's buildings keep under it whatever the sort. */
const byGroup =
  (value: (group: BuildingGroup) => number) =>
  (a: BuildingView, b: BuildingView): number =>
    value(a.line.group) - value(b.line.group);

function goodName(naming: StatisticsNaming, goodType: number): string {
  return naming.goodLabel(goodType) ?? naming.goodIdOf(goodType) ?? `#${goodType}`;
}

/** Each product's rate on its own line, for a tooltip. */
function goodsTip(naming: StatisticsNaming, goods: readonly GoodRate[]): string {
  const copy = messages().hud.statisticsBuildings;
  return goods
    .map((good) =>
      formatMessage(copy.goodRate, { good: goodName(naming, good.goodType), rate: formatRate(good.rate) }),
    )
    .join('\n');
}

function writeGoods(naming: StatisticsNaming, cell: HTMLElement, goods: readonly GoodRate[]): void {
  const shown = goods.slice(0, GOODS_SHOWN).map((good) => good.goodType);
  const key = shown.join(',');
  if (cell.dataset.goods !== key) {
    cell.dataset.goods = key;
    cell.replaceChildren(
      ...shown.map((goodType) => {
        const holder = element('span', 'on-stats-icon', goodIconMarkup(GOOD_ICON_PX));
        const frame = holder.querySelector('.on-good__frame');
        const id = naming.goodIdOf(goodType);
        if (id !== undefined && frame instanceof HTMLElement) naming.paintGood?.(frame, id, GOOD_ICON_PX);
        return holder;
      }),
    );
  }
  setTip(cell, goodsTip(naming, goods));
}

/** A building's rate against its best sibling's as a bar, or the word for one too young to judge. */
function writeShare(cell: HTMLElement, line: BuildingLine): void {
  const copy = messages().hud.statisticsBuildings;
  let bar = cell.querySelector<HTMLElement>('.on-stats-bldg__bar');
  let word = cell.querySelector<HTMLElement>('.on-stats-bldg__young');
  if (bar === null || word === null) {
    bar = element('span', 'on-stats-bldg__bar');
    word = element('span', 'on-stats-bldg__young');
    write(word, copy.young);
    cell.replaceChildren(bar, word);
  }
  const member = line.line === 'member' ? line.member : null;
  const young = member !== null && member.young && member.stage === 'standing';
  const share = member?.share ?? null;
  setHidden(word, !young);
  setHidden(bar, young || share === null);
  if (share !== null) setStyleVar(bar, '--fill', `${Math.round(share * 100)}%`);
  bar.classList.toggle('on-stats-bldg__bar--below', member?.warning === 'below');
  setTip(
    cell,
    young
      ? formatMessage(copy.youngTip, { minutes: formatNumber(YOUNG_MINUTES) })
      : share === null
        ? ''
        : formatMessage(copy.shareTip, { percent: formatNumber(Math.round(share * 100)) }),
  );
}

/** What a line warns of: a building's own warning, or the group's counts. */
function warningTip(line: BuildingLine): string {
  const copy = messages().hud.statisticsBuildings;
  if (line.line === 'member') {
    return line.member.warning === null ? '' : copy.warningsOne[line.member.warning];
  }
  return [...line.group.warnings]
    .map(([warning, count]) => formatMessage(copy.warnings[warning], { count: formatNumber(count) }))
    .join('\n');
}

function countText(line: BuildingLine): string {
  const copy = messages().hud.statisticsBuildings;
  if (line.line === 'member') {
    return line.member.stage === 'standing' ? '' : copy.stages[line.member.stage];
  }
  const { standing, sites } = line.group;
  return sites === 0 ? formatNumber(standing) : `${formatNumber(standing)}+${formatNumber(sites)}`;
}

function staffText(line: BuildingLine): string {
  const { staffed, posts } =
    line.line === 'member' ? line.member : { staffed: line.group.staffed, posts: line.group.posts };
  if (line.line === 'member' && line.member.stage !== 'standing') return '';
  return posts === 0 ? NO_FIGURE : `${formatNumber(staffed)}/${formatNumber(posts)}`;
}

function rateText(line: BuildingLine): string {
  if (!line.group.produces) return NO_FIGURE;
  const rate = line.line === 'member' ? line.member.rate : line.group.rate;
  if (line.line === 'member' && line.member.stage !== 'standing') return '';
  return rate === null ? NO_FIGURE : formatRate(rate);
}

export function createBuildingsTable(deps: BuildingsTableDeps): TableGrid<BuildingView, string> {
  const copy = messages().hud.statisticsBuildings;
  const columns: GridColumn<BuildingView>[] = [
    {
      id: 'name',
      label: copy.columns.name,
      tip: copy.tips.name,
      track: 'minmax(120px, 1fr)',
      truncate: true,
      text: (view) => view.name,
      compare: (a, b) =>
        kindRank(a.line.group.kind) - kindRank(b.line.group.kind) ||
        compareLabels()(a.groupName, b.groupName) ||
        a.line.group.type - b.line.group.type,
    },
    {
      id: 'count',
      label: copy.columns.count,
      tip: copy.tips.count,
      track: '64px',
      numeric: true,
      opensDescending: true,
      text: (view) => countText(view.line),
      compare: byGroup((group) => group.standing + group.sites),
    },
    {
      id: 'staff',
      label: copy.columns.staff,
      tip: copy.tips.staff,
      track: '64px',
      numeric: true,
      opensDescending: true,
      text: (view) => staffText(view.line),
      compare: byGroup((group) => (group.posts === 0 ? -1 : group.staffed / group.posts)),
    },
    {
      id: 'rate',
      label: copy.columns.rate,
      tip: copy.tips.rate,
      track: '64px',
      numeric: true,
      opensDescending: true,
      text: (view) => rateText(view.line),
      compare: byGroup((group) => group.rate ?? -1),
      render: (view, cell) => {
        const goods = view.line.line === 'member' ? view.line.member.goods : view.line.group.goods;
        setTip(cell, goodsTip(deps.naming, goods));
      },
    },
    {
      id: 'goods',
      label: copy.columns.goods,
      tip: copy.tips.goods,
      track: '64px',
      collapseBelow: GOODS_COLLAPSE_BELOW,
      render: (view, cell) =>
        writeGoods(
          deps.naming,
          cell,
          view.line.line === 'member' ? view.line.member.goods : view.line.group.goods,
        ),
    },
    {
      id: 'share',
      label: copy.columns.share,
      tip: copy.tips.share,
      track: '84px',
      render: (view, cell) => writeShare(cell, view.line),
    },
    {
      id: 'warning',
      label: copy.columns.warning,
      icon: GLYPH.warning,
      track: BUTTON_TRACK,
      opensDescending: true,
      compare: byGroup(warningCount),
      render: (view, cell) => {
        const tip = warningTip(view.line);
        let glyph = cell.querySelector<HTMLElement>('.on-stats-bldg__warn');
        if (glyph === null) {
          glyph = element('span', 'on-stats-bldg__warn', GLYPH.warning);
          cell.append(glyph);
        }
        setHidden(glyph, tip === '');
        setTip(cell, tip);
      },
    },
    {
      id: 'go',
      label: '',
      track: BUTTON_TRACK,
      render: ({ line }, cell) => {
        if (line.line === 'group' && groupOpens(line.group)) {
          roundButtonCell(cell, GLYPH.down, copy.openGroup);
          return;
        }
        const single = line.line === 'member' || line.group.members.length === 1;
        roundButtonCell(cell, GLYPH.center, copy.show, !single);
      },
    },
  ];
  return createTableGrid<BuildingView, string>({
    label: copy.table,
    columns,
    keyOf: (view) => view.line.key,
    sort: DEFAULT_BUILDINGS_SORT,
    sortsLive: true,
    empty: copy.none,
    rowClass: ({ line }) => {
      if (line.line === 'member') return BUILDING_ROW_CLASS.member;
      if (!groupOpens(line.group)) return null;
      return line.open ? BUILDING_ROW_CLASS.open : BUILDING_ROW_CLASS.group;
    },
    onActivate: deps.onActivate,
    expanded: ({ line }) => (line.line === 'group' && groupOpens(line.group) ? line.open : null),
    onExpand: deps.onExpand,
  });
}
