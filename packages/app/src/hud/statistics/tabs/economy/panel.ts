import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, onPress, setClass, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import type { BuildingState, LiveBuilding } from '../../buildings.js';
import { createStatChart } from '../../chart/stat-chart.js';
import type { StatisticsRange } from '../../reads.js';
import type { SeatBuildings, StatisticsNaming } from '../../tab.js';
import type { EconomyIndex, GoodLinks } from './chain.js';
import { formatBalance, formatRate, lastsText, NO_FIGURE } from './format.js';
import { isStopped, type ProducerRow, producerList } from './producers.js';
import type { GoodRow } from './rows.js';

/** Design px of the panel's charts: the panel's width less its padding. */
const CHART_W = 276;
const STOCK_CHART_H = 110;
const FLOW_CHART_H = 100;
const HEAD_ICON_PX = 25;
const CHIP_ICON_PX = 18;
const COUNT_GLYPH = '\u00D7';
/** The flow chart's inks, read apart on parchment: made in a dark ok green, used in the paper's error tone. */
const MADE_COLOUR = 0x4f6e3c;
const USED_COLOUR = 0x783321;

/** The figures one read gives the panel. */
export interface GoodPanelView {
  readonly row: GoodRow;
  /** Any good's row, for the chain's links. */
  readonly rowOf: (goodType: number) => GoodRow;
  readonly ticks: readonly number[];
  /** Units made and used per minute up to each sample (`perMinute`). */
  readonly produced: readonly (number | null)[];
  readonly consumed: readonly (number | null)[];
  readonly nowTick: number;
  readonly shown: StatisticsRange;
}

export interface GoodPanelDeps {
  readonly naming: StatisticsNaming;
  readonly index: EconomyIndex;
  readonly buildings: SeatBuildings;
  readonly peopleIn: (jobType: number) => number;
  readonly onPickGood: (goodType: number) => void;
  readonly onBuilding: (id: number, event: MouseEvent) => void;
  readonly onClose: () => void;
}

export interface GoodPanel {
  readonly element: HTMLElement;
  update(view: GoodPanelView): void;
  /** Read the producers' states and the consumers' counts afresh. */
  live(): void;
}

function section(
  title: string,
  list: 'rows' | 'chips',
): { readonly root: HTMLElement; readonly body: HTMLElement } {
  const root = element('section', 'on-stats-good__section');
  const heading = element('h4', 'on-stats-good__heading');
  write(heading, title);
  const body = element('div', `on-stats-good__${list}`);
  root.append(heading, body);
  return { root, body };
}

/** A named figure on one line: a use's rate, a consuming house's or a gathering job's count. */
function figure(label: string, value: string, extra: string): HTMLElement {
  const node = element('p', `on-stats-use${extra}`);
  const name = element('span', 'on-stats-use__name');
  write(name, label);
  const amount = element('span', 'on-stats-use__value');
  write(amount, value);
  node.append(name, amount);
  return node;
}

function goodIcon(paint: StatisticsNaming['paintGood'], goodId: string | undefined, px: number): HTMLElement {
  const holder = element('span', 'on-stats-icon', goodIconMarkup(px));
  const frame = holder.querySelector('.on-good__frame');
  if (goodId !== undefined && frame instanceof HTMLElement) paint?.(frame, goodId, px);
  return holder;
}

/** The detail of one good beside the table: its stock over time, its recipe links, and the seat's
 *  buildings that make and use it. */
export function createGoodPanel(deps: GoodPanelDeps): GoodPanel {
  const copy = messages().hud.statisticsEconomy;
  const waiting = messages().hud.statisticsWindow.chartWaiting;
  const { naming } = deps;
  const root = element('aside', 'on-stats-good');

  const head = element('header', 'on-stats-good__head');
  const headIcon = element('span', 'on-stats-good__icon');
  const title = element('h3', 'on-stats-good__title');
  const close = button('on-round on-stats-good__close', GLYPH.close);
  close.setAttribute('aria-label', copy.close);
  setTip(close, copy.close);
  close.addEventListener('click', () => deps.onClose());
  head.append(headIcon, title, close);
  const line = element('p', 'on-stats-good__line');
  const lineGlyph = element('span', 'on-stats-good__alert', GLYPH.warning);
  const lineText = element('span', '');
  line.append(lineGlyph, lineText);

  const stockChart = createStatChart({
    kind: 'line',
    label: copy.stockChart,
    width: CHART_W,
    height: STOCK_CHART_H,
    legend: 'none',
    empty: waiting,
  });
  const flowChart = createStatChart({
    kind: 'line',
    label: copy.flowChart,
    width: CHART_W,
    height: FLOW_CHART_H,
    empty: waiting,
    format: (perMinute) => (Number.isInteger(perMinute) ? formatNumber(perMinute) : formatRate(perMinute)),
    integer: false,
  });
  const inputs = section(copy.madeFrom, 'chips');
  const outputs = section(copy.usedFor, 'chips');
  const producers = section(copy.producers, 'rows');
  const consumers = section(copy.consumers, 'rows');
  root.append(
    head,
    line,
    stockChart.element,
    flowChart.element,
    inputs.root,
    outputs.root,
    producers.root,
    consumers.root,
  );

  let shownGood: number | null = null;
  let links: GoodLinks | null = null;
  let current: GoodPanelView | null = null;
  /** Building types the player opened to list each building. */
  const expanded = new Set<number>();
  let producersKey = '';
  let consumersKey = '';

  const chip = (row: GoodRow): HTMLElement => {
    const node = button('on-stats-chip');
    const glyph = element('span', 'on-stats-chip__alert', GLYPH.warning);
    glyph.hidden = row.alert !== 'out';
    const name = element('span', 'on-stats-chip__name');
    write(name, row.name);
    const stock = element('span', 'on-stats-chip__stock');
    write(stock, row.stock === null ? NO_FIGURE : formatNumber(row.stock));
    node.append(goodIcon(naming.paintGood, row.goodId, CHIP_ICON_PX), glyph, name, stock);
    setClass(node, 'on-stats-chip--out', row.alert === 'out');
    const tip =
      row.stock === null || row.stock === 0
        ? formatMessage(copy.linkTipNone, { good: row.name })
        : formatMessage(copy.linkTip, {
            good: row.name,
            stock: formatNumber(row.stock),
            balance: row.flow === null ? NO_FIGURE : formatBalance(row.flow.balance),
          });
    setTip(node, tip);
    node.addEventListener('click', () => deps.onPickGood(row.goodType));
    return node;
  };

  const writeChain = (view: GoodPanelView, goodLinks: GoodLinks): void => {
    inputs.body.replaceChildren(...goodLinks.inputs.map((good) => chip(view.rowOf(good))));
    outputs.body.replaceChildren(...goodLinks.outputs.map((good) => chip(view.rowOf(good))));
    setHidden(inputs.root, goodLinks.inputs.length === 0);
    setHidden(outputs.root, goodLinks.outputs.length === 0);
  };

  const stateText = (state: BuildingState): string => {
    switch (state.kind) {
      case 'missingInput':
        return formatMessage(copy.states.missingInput, {
          good: naming.goodLabel(state.goodType) ?? NO_FIGURE,
        });
      case 'stopped':
        return state.label;
      default:
        return copy.states[state.kind];
    }
  };

  const buildingRow = (row: ProducerRow, member: boolean): HTMLElement => {
    const { building } = row;
    const stopped = isStopped(building.state);
    const node = button(`on-stats-bld${member ? ' on-stats-bld--member' : ''}`);
    const name = element('span', 'on-stats-bld__name');
    write(name, row.name);
    const state = element('span', 'on-stats-bld__state');
    if (stopped) state.innerHTML = GLYPH.warning;
    state.append(stateText(building.state));
    setClass(node, 'on-stats-bld--stopped', stopped);
    setClass(node, 'on-stats-bld--site', building.state.kind === 'site');
    node.append(name, state);
    setTip(node, `${building.status}. ${copy.buildingTip}`);
    onPress(node, (event) => deps.onBuilding(building.id, event));
    return node;
  };

  const producerNodes = (live: readonly LiveBuilding[], rewrite: () => void): HTMLElement[] => {
    if (live.length === 0) return [];
    const list = producerList(live, (type) => naming.buildingLabel(type) ?? `#${type}`);
    if (list.kind === 'rows') return list.rows.map((row) => buildingRow(row, false));
    const nodes: HTMLElement[] = [];
    for (const group of list.groups) {
      const [only] = group.rows;
      if (group.rows.length === 1 && only !== undefined) {
        nodes.push(buildingRow(only, false));
        continue;
      }
      const open = expanded.has(group.type);
      const stopped = group.rows.some((row) => isStopped(row.building.state));
      const node = button('on-stats-bld on-stats-bld--group', GLYPH.down);
      node.setAttribute('aria-expanded', String(open));
      const name = element('span', 'on-stats-bld__name');
      write(name, group.name);
      const state = element('span', 'on-stats-bld__state');
      if (stopped) state.innerHTML = GLYPH.warning;
      state.append(formatMessage(copy.groupWorking, { working: group.working, total: group.rows.length }));
      setClass(node, 'on-stats-bld--stopped', stopped);
      node.append(name, state);
      setTip(node, copy.expand);
      node.addEventListener('click', () => {
        if (open) expanded.delete(group.type);
        else expanded.add(group.type);
        rewrite();
      });
      nodes.push(node);
      if (open) nodes.push(...group.rows.map((row) => buildingRow(row, true)));
    }
    return nodes;
  };

  /** The houses that make the good with their states, then the jobs that gather it elsewhere. */
  const writeProducers = (goodLinks: GoodLinks, force: boolean): void => {
    const live = deps.buildings.states(goodLinks.producers);
    const people = goodLinks.gatherers.map((job) => ({ job, count: deps.peopleIn(job) }));
    const key = `${[...expanded].join(',')}|${live.map(liveKey).join(';')}|${people.map((p) => p.count).join(',')}`;
    if (key === producersKey && !force) return;
    producersKey = key;
    const nodes = [
      ...producerNodes(live, () => writeProducers(goodLinks, true)),
      ...people.map(({ job, count }) =>
        figure(naming.jobLabel(job) ?? `#${job}`, `${COUNT_GLYPH}${formatNumber(count)}`, ''),
      ),
    ];
    if (nodes.length === 0) {
      const none = element('p', 'on-stats-good__none');
      write(none, copy.producersNone);
      nodes.push(none);
    }
    producers.body.replaceChildren(...nodes);
  };

  const writeConsumers = (view: GoodPanelView, goodLinks: GoodLinks): void => {
    const counts = deps.buildings.counts(goodLinks.consumers);
    const owned = goodLinks.consumers
      .map((type) => ({ type, count: counts.get(type) ?? 0 }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count);
    const rate = view.row.flow === null ? NO_FIGURE : formatRate(view.row.flow.consumed);
    const key = `${rate}|${goodLinks.buildsWith}|${owned.map(({ type, count }) => `${type}:${count}`).join(',')}`;
    if (key === consumersKey) return;
    consumersKey = key;
    consumers.body.replaceChildren(
      figure(copy.usedTotal, formatMessage(copy.perMinute, { rate }), ' on-stats-use--total'),
      ...owned.map(({ type, count }) =>
        figure(naming.buildingLabel(type) ?? `#${type}`, `${COUNT_GLYPH}${formatNumber(count)}`, ''),
      ),
      ...(goodLinks.buildsWith ? [figure(copy.construction, '', '')] : []),
    );
  };

  const live = (): void => {
    if (current === null || links === null) return;
    writeProducers(links, false);
    writeConsumers(current, links);
  };

  return {
    element: root,
    update(view) {
      const { row } = view;
      current = view;
      if (shownGood !== row.goodType) {
        shownGood = row.goodType;
        links = deps.index.linksOf(row.goodType);
        headIcon.replaceChildren(goodIcon(naming.paintGood, row.goodId, HEAD_ICON_PX));
        expanded.clear();
        producersKey = '';
        consumersKey = '';
      }
      write(title, row.name);
      setTip(title, row.name);
      const stock = formatMessage(copy.stock, {
        stock: row.stock === null ? NO_FIGURE : formatNumber(row.stock),
      });
      const lasts =
        row.lasts.kind === 'falls'
          ? formatMessage(copy.lasts, { time: lastsText(row.lasts, row.stock) })
          : null;
      write(lineText, lasts === null ? stock : `${stock} · ${lasts}`);
      lineGlyph.hidden = row.alert !== 'out';
      setClass(line, 'on-stats-good__line--out', row.alert === 'out');
      setClass(line, 'on-stats-good__line--low', row.alert === 'low');
      const rangeMinutes = view.shown;
      stockChart.update({
        ticks: view.ticks,
        series: [{ id: 'stock', label: copy.stockChart, values: row.trend }],
        nowTick: view.nowTick,
        rangeMinutes,
      });
      flowChart.update({
        ticks: view.ticks,
        series: [
          { id: 'made', label: copy.made, values: view.produced, colour: MADE_COLOUR, own: true },
          { id: 'used', label: copy.used, values: view.consumed, colour: USED_COLOUR },
        ],
        nowTick: view.nowTick,
        rangeMinutes,
      });
      if (links !== null) writeChain(view, links);
      consumersKey = '';
      live();
    },
    live,
  };
}

function liveKey(building: LiveBuilding): string {
  const { state } = building;
  const detail = state.kind === 'missingInput' ? state.goodType : state.kind === 'stopped' ? state.label : '';
  return `${building.id}:${state.kind}:${detail}:${building.status}`;
}
