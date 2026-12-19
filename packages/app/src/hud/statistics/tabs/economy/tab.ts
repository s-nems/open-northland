import type { ContentSet } from '@open-northland/data';
import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { STOCK_OVERVIEW_GLYPH } from '@open-northland/ui/icons';
import { createCategoryTabs } from '@open-northland/ui/parts/category-tabs';
import { element, setClass, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { gestureOf } from '../../../dom/residents-window.js';
import { createRangePicker } from '../../range-picker.js';
import {
  LIVE_READ_TICKS,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsUpdate,
} from '../../tab.js';
import { type EconomyIndex, economyIndex } from './chain.js';
import { formatBalance, lastsText, NO_FIGURE } from './format.js';
import { GOODS_GROUPS, type GoodsGroup, type GoodsGroups, goodsGroups } from './groups.js';
import { createGoodPanel } from './panel.js';
import { foodTotal, type GoodRow, goodRow, goodRows, perMinute } from './rows.js';
import { createGoodsTable } from './table.js';
import './economy.css';

/** Design px of a category tab's good icon. */
const CATEGORY_ICON_PX = 20;

/** The filter's tabs: every good first, then the groups. */
const CATEGORIES: readonly (GoodsGroup | null)[] = [null, ...GOODS_GROUPS];

const groupsByContent = new WeakMap<ContentSet, GoodsGroups>();
function groupsOf(content: ContentSet): GoodsGroups {
  let groups = groupsByContent.get(content);
  if (groups === undefined) {
    groups = goodsGroups(content);
    groupsByContent.set(content, groups);
  }
  return groups;
}

const indexes = new WeakMap<ContentSet, EconomyIndex>();
function indexOf(content: ContentSet): EconomyIndex {
  let index = indexes.get(content);
  if (index === undefined) {
    index = economyIndex(content, (jobType) => systems.jobGatherGoods({ content }, jobType), {
      formOf: (goodType) => systems.edibleGoodFormOf(content, goodType),
      eaten: (goodType) => systems.isFoodIn(content, goodType),
    });
    indexes.set(content, index);
  }
  return index;
}

/** `stock` with each dish's units moved onto the food it becomes: a dish at its maker is held as that
 *  food, the good the history counts it under, never as a row of its own. */
function asStockedForms(content: ContentSet, stock: ReadonlyMap<number, number>): Map<number, number> {
  const forms = new Map<number, number>();
  for (const [good, units] of stock) {
    const form = systems.edibleGoodFormOf(content, good);
    forms.set(form, (forms.get(form) ?? 0) + units);
  }
  return forms;
}

/** The economy section: the seat's goods with their stock and flow, and a selected good's detail. */
export const createEconomyTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsEconomy;
  const root = element('div', 'on-stats-tab on-stats-economy');
  const bar = element('div', 'on-stats-economy__bar');
  const body = element('div', 'on-stats-economy__body');
  const list = element('div', 'on-stats-economy__list');
  const empty = element('p', 'on-stats-empty');
  root.append(bar, body);

  const groups = groupsOf(deps.content);
  const inCategory = (goodType: number, group: GoodsGroup | null): boolean =>
    group === null || groups.groupOf(goodType) === group;
  let category: GoodsGroup | null = null;
  let selected: number | null = null;
  let rows: readonly GoodRow[] = [];
  let latest: StatisticsUpdate | null = null;
  let liveAt = -1;
  /** The answers' version the last live read saw, and whether its own answers may still land. */
  let liveVersion = -1;
  let awaitingAnswers = false;
  const readLive = (tick: number, renewed: boolean): void => {
    if (renewed) liveAt = tick;
    awaitingAnswers = renewed;
    liveVersion = deps.buildings.version();
    panel.live();
  };

  const categoryTabs = createCategoryTabs(
    [STOCK_OVERVIEW_GLYPH, ...GOODS_GROUPS.map(() => goodIconMarkup(CATEGORY_ICON_PX))],
    copy.categories,
    (index) => {
      const next = CATEGORIES[index] ?? null;
      if (next === category) return;
      deps.cue('confirm');
      category = next;
      table.thaw();
      if (draw()) drawPanel();
    },
  );
  categoryTabs.element.classList.add('on-stats-economy__categories');
  // The tabs are icons: the chosen one's name beside them.
  const categoryName = element('span', 'on-stats-economy__category');
  const frames = categoryTabs.element.querySelectorAll<HTMLElement>('.on-good__frame');
  for (const [index, group] of GOODS_GROUPS.entries()) {
    const frame = frames[index];
    const icon = groups.icons[group];
    if (frame !== undefined && icon !== undefined) deps.naming.paintGood?.(frame, icon, CATEGORY_ICON_PX);
  }
  const range = createRangePicker(deps.pickRange);
  bar.append(categoryTabs.element, categoryName, range.element);

  const select = (goodType: number): void => {
    selected = goodType;
    table.select(goodType);
    drawPanel();
  };

  const table = createGoodsTable({
    ...(deps.naming.paintGood !== undefined ? { paintGood: deps.naming.paintGood } : {}),
    onActivate: (row) => {
      if (row.goodType === selected) return;
      deps.cue('confirm');
      select(row.goodType);
    },
  });
  // The food group's sum over every good eaten, read as one good.
  const food = element('p', 'on-stats-figures on-stats-economy__food');
  const foodName = element('b', 'on-stats-economy__food-name');
  write(foodName, copy.foodTotal);
  const foodStock = element('span', '');
  const foodBalance = element('span', '');
  const foodLasts = element('span', 'on-stats-economy__food-lasts');
  food.append(foodName, foodStock, foodBalance, foodLasts);
  setTip(food, copy.foodTotalTip);
  list.append(food, table.element, empty);

  const panel = createGoodPanel({
    naming: deps.naming,
    index: indexOf(deps.content),
    buildings: deps.buildings,
    peopleIn: deps.peopleIn,
    onPickGood: (goodType) => {
      deps.cue('confirm');
      if (!inCategory(goodType, category)) {
        category = null;
        draw();
      }
      select(goodType);
      table.reveal(goodType);
    },
    onBuilding: (id, event) => deps.select([id], gestureOf(event) === 'show'),
    flat: copy.flowNone,
  });
  // The panel's place stays taken while no good is chosen, so the list never changes its width.
  const unchosen = element('aside', 'on-stats-good on-stats-good--empty');
  const unchosenNote = element('p', 'on-stats-good__none');
  write(unchosenNote, copy.noGoodChosen);
  unchosen.append(unchosenNote);
  body.append(list, panel.element, unchosen);

  const drawPanel = (): void => {
    const shown = latest !== null && selected !== null;
    setHidden(panel.element, !shown);
    setHidden(unchosen, shown);
    if (latest === null || selected === null) return;
    const { stats } = latest;
    const rowOf = (goodType: number): GoodRow =>
      rows.find((row) => row.goodType === goodType) ?? goodRow(stats, goodType, deps.naming);
    const { ticks, produced, consumed } = stats.history;
    const fromStart = stats.fromTick === 0;
    const rate = (counter: readonly number[] | undefined): (number | null)[] =>
      perMinute(ticks, counter ?? [], fromStart);
    panel.update({
      row: rowOf(selected),
      rowOf,
      ticks,
      produced: rate(produced.get(selected)),
      consumed: rate(consumed.get(selected)),
      nowTick: latest.nowTick,
      shown: latest.shown,
    });
    liveAt = deps.tick();
    awaitingAnswers = true;
    liveVersion = deps.buildings.version();
  };

  const drawFood = (): void => {
    setHidden(food, category !== 'food' || latest === null);
    if (category !== 'food' || latest === null) return;
    const total = foodTotal(rows, groups.edible, latest.stats.history.ticks.length);
    write(foodStock, formatMessage(copy.stock, { stock: formatNumber(total.stock ?? 0) }));
    write(
      foodBalance,
      formatMessage(copy.foodBalance, {
        balance: total.flow === null ? NO_FIGURE : formatBalance(total.flow.balance),
      }),
    );
    setHidden(foodLasts, total.lasts.kind !== 'falls');
    write(foodLasts, formatMessage(copy.lasts, { time: lastsText(total.lasts, total.stock) }));
    setClass(foodLasts, 'on-stats-lasts--out', total.alert === 'out');
    setClass(foodLasts, 'on-stats-lasts--low', total.alert === 'low');
  };

  let revealSelected = false;
  /** Draw the list; true when it chose another good for the panel, which the caller then draws. */
  const draw = (): boolean => {
    categoryTabs.update(
      CATEGORIES.map((id) => ({
        label: id === null ? copy.all : copy.groups[id],
        empty: id !== null && !rows.some((row) => inCategory(row.goodType, id)),
        marked: false,
      })),
      CATEGORIES.indexOf(category),
    );
    write(categoryName, category === null ? copy.all : copy.groups[category]);
    const shown = rows.filter((row) => inCategory(row.goodType, category));
    drawFood();
    setHidden(table.element, shown.length === 0);
    setHidden(empty, shown.length > 0);
    write(empty, rows.length === 0 ? messages().hud.statisticsWindow.empty.economy : copy.emptyCategory);
    table.update(shown);
    // The panel always shows a good: the list's first while none is chosen or the category leaves the
    // chosen one out. A chain link's good the seat never held stays, though no row lists it.
    const first = table.first();
    const chose = first !== null && (selected === null || !inCategory(selected, category));
    if (chose) selected = first;
    table.select(selected);
    // A tab shown again lights and moves to the chosen good's row.
    if (revealSelected && selected !== null && shown.length > 0) {
      revealSelected = false;
      table.reveal(selected);
    }
    return chose;
  };

  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => panel.fit());
  resize?.observe(panel.element);

  return {
    element: root,
    update(update) {
      latest = update;
      rows = goodRows(update.stats, deps.naming, asStockedForms(deps.content, deps.liveStock()));
      range.update(update.shown, update.nowTick);
      draw();
      drawPanel();
    },
    show() {
      table.thaw();
      revealSelected = true;
    },
    refresh() {
      if (selected === null || latest === null) return;
      const tick = deps.tick();
      const due = tick - liveAt >= LIVE_READ_TICKS || tick < liveAt;
      // A read asks for answers that land frames later; reading again then, or while paused, shows them.
      const landed = deps.buildings.version() !== liveVersion && (awaitingAnswers || tick === liveAt);
      if (due || landed) readLive(tick, due);
    },
    forget() {
      selected = null;
    },
    onKey: (event) => table.onKey(event),
    dispose: () => {
      resize?.disconnect();
      root.remove();
    },
  };
};
