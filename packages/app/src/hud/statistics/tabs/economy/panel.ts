import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, onPress, setClass, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import type { BuildingState, LiveBuilding } from '../../buildings.js';
import { createFittedChart } from '../../fitted-chart.js';
import type { StatisticsRange } from '../../reads.js';
import type { SeatBuildings, StatisticsNaming } from '../../tab.js';
import type { EconomyIndex, GoodLinks } from './chain.js';
import { formatBalance, formatRate, lastsText, NO_FIGURE } from './format.js';
import { createKeyedList, type KeyedNode } from './keyed-list.js';
import { isStopped, type ProducerRow, producerList } from './producers.js';
import type { GoodRow } from './rows.js';

/** Design px of the panel's charts before it is laid out, and their heights, lower in a panel too short
 *  to show the buildings under them. */
const CHART_W = 256;
/** Design px of the panel's padding and scrollbar gutter, which the charts leave free of its width. */
const CHART_INSET_W = 34;
const STOCK_CHART_H = 110;
const FLOW_CHART_H = 100;
const LOW_CHART_H = 80;
const LOW_PANEL_BELOW = 520;
const HEAD_ICON_PX = 25;
const CHIP_ICON_PX = 18;
const COUNT_GLYPH = '\u00D7';
/** Recipe links a list shows before a press shows the rest. */
const LINKS_SHOWN = 6;
/** The flow chart's inks, read apart on parchment: made in a dark ok green, used in the paper's error
 *  tone and dashed, so they read apart without colour too. */
const MADE_COLOUR = 0x4f6e3c;
const USED_COLOUR = 0x783321;
const USED_DASH = '4 3';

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
  /** The flow chart's sentence while nothing is made or used over the range. */
  readonly flat: string;
}

export interface GoodPanel {
  readonly element: HTMLElement;
  update(view: GoodPanelView): void;
  /** Read the producers' states and the consumers' counts afresh. */
  live(): void;
  /** Size the charts to the panel's width and height. */
  fit(): void;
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
function figure(key: string, label: string, value: string, extra: string): KeyedNode {
  return {
    key,
    shows: [label, value].join('|'),
    build: () => {
      const node = element('p', `on-stats-use${extra}`);
      const name = element('span', 'on-stats-use__name');
      write(name, label);
      const amount = element('span', 'on-stats-use__value');
      write(amount, value);
      node.append(name, amount);
      return node;
    },
  };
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
  const { naming } = deps;
  const root = element('aside', 'on-stats-good');

  const head = element('header', 'on-stats-good__head');
  const headIcon = element('span', 'on-stats-good__icon');
  const title = element('h3', 'on-stats-good__title');
  head.append(headIcon, title);
  const line = element('p', 'on-stats-good__line');
  const lineGlyph = element('span', 'on-stats-good__alert', GLYPH.warning);
  const lineText = element('span', '');
  line.append(lineGlyph, lineText);

  const stockCaption = element('h4', 'on-stats-good__caption');
  write(stockCaption, copy.stockChart);
  const stockChart = createFittedChart(
    { kind: 'line', label: copy.stockChart, legend: 'none', flat: copy.stockNone },
    CHART_W,
    STOCK_CHART_H,
  );
  const flowCaption = element('h4', 'on-stats-good__caption');
  write(flowCaption, copy.flowChart);
  const flowChart = createFittedChart(
    {
      kind: 'line',
      label: copy.flowChart,
      flat: deps.flat,
      format: (perMinute) => (Number.isInteger(perMinute) ? formatNumber(perMinute) : formatRate(perMinute)),
      integer: false,
    },
    CHART_W,
    FLOW_CHART_H,
  );
  const inputs = section(copy.madeFrom, 'chips');
  const outputs = section(copy.usedFor, 'chips');
  const producers = section(copy.producers, 'rows');
  const becomes = section(copy.becomes, 'chips');
  const consumers = section(copy.consumers, 'rows');
  const lists = {
    inputs: createKeyedList(inputs.body),
    outputs: createKeyedList(outputs.body),
    producers: createKeyedList(producers.body),
    becomes: createKeyedList(becomes.body),
    consumers: createKeyedList(consumers.body),
  };
  // Where the good comes from and goes to answers the panel's question; the recipe links come after.
  root.append(
    head,
    line,
    stockCaption,
    stockChart.element,
    flowCaption,
    flowChart.element,
    producers.root,
    becomes.root,
    consumers.root,
    inputs.root,
    outputs.root,
  );

  let shownGood: number | null = null;
  let links: GoodLinks | null = null;
  let current: GoodPanelView | null = null;
  /** Building types the player opened to list each building. */
  const expanded = new Set<number>();
  /** The link lists the player opened past their first few. */
  const allLinks = new Set<'inputs' | 'outputs'>();
  /** The building each consuming type showed last, so the next press shows the one after it. */
  const lastConsumer = new Map<number, number>();

  const chip = (row: GoodRow): KeyedNode => ({
    key: `g${row.goodType}`,
    shows: [row.name, row.goodId, row.stock, row.alert, row.flow?.balance].join('|'),
    build: () => buildChip(row),
  });
  const buildChip = (row: GoodRow): HTMLElement => {
    const node = button('on-stats-link');
    const glyph = element('span', 'on-stats-link__alert', GLYPH.warning);
    glyph.hidden = row.alert !== 'out';
    const name = element('span', 'on-stats-link__name');
    write(name, row.name);
    const stock = element('span', 'on-stats-link__stock');
    write(stock, row.stock === null ? NO_FIGURE : formatNumber(row.stock));
    node.append(goodIcon(naming.paintGood, row.goodId, CHIP_ICON_PX), glyph, name, stock);
    setClass(node, 'on-stats-link--out', row.alert === 'out');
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

  /** A list of links: the first few, then one press for the rest. A list keeps a node whose content
   *  stayed across goods, so a handler reads the good shown at the press, never the one it was built for. */
  const writeLinks = (list: 'inputs' | 'outputs', goods: readonly number[], view: GoodPanelView): void => {
    const whole = allLinks.has(list) || goods.length <= LINKS_SHOWN + 1;
    const shown = whole ? goods : goods.slice(0, LINKS_SHOWN);
    const nodes = shown.map((good) => chip(view.rowOf(good)));
    if (!whole) {
      const words = formatMessage(copy.moreLinks, { count: formatNumber(goods.length - shown.length) });
      nodes.push({
        key: 'more',
        shows: words,
        build: () => {
          const more = button('on-stats-link on-stats-link--more');
          write(more, words);
          more.addEventListener('click', () => {
            allLinks.add(list);
            if (current !== null && links !== null) writeLinks(list, links[list], current);
          });
          return more;
        },
      });
    }
    lists[list].write(nodes);
  };

  const writeChain = (view: GoodPanelView, goodLinks: GoodLinks): void => {
    // A dish is stocked and eaten as the food it becomes, which counts what it makes and where it goes.
    setHidden(becomes.root, goodLinks.becomes === null);
    lists.becomes.write(goodLinks.becomes === null ? [] : [chip(view.rowOf(goodLinks.becomes))]);
    writeLinks('inputs', goodLinks.inputs, view);
    writeLinks('outputs', goodLinks.outputs, view);
    setHidden(inputs.root, goodLinks.inputs.length === 0);
    setHidden(outputs.root, goodLinks.outputs.length === 0);
  };

  const stateText = (state: BuildingState): string => {
    switch (state.kind) {
      case 'missingInput': {
        // With the good in store, the house waits for a carrier, not for the good to be made.
        const stocked = (current?.rowOf(state.goodType).stock ?? 0) > 0;
        return formatMessage(stocked ? copy.states.awaitingInput : copy.states.missingInput, {
          good: naming.goodLabel(state.goodType) ?? NO_FIGURE,
        });
      }
      case 'stopped':
        return state.label;
      default:
        return copy.states[state.kind];
    }
  };

  const buildingRow = (row: ProducerRow, member: boolean): KeyedNode => {
    const { building } = row;
    const stopped = isStopped(building.state);
    const words = stateText(building.state);
    return {
      key: `b${building.id}`,
      shows: [member, row.name, building.state.kind, words, building.status].join('|'),
      build: () => {
        const node = button(`on-stats-bld${member ? ' on-stats-bld--member' : ''}`);
        const name = element('span', 'on-stats-bld__name');
        write(name, row.name);
        const state = element('span', 'on-stats-bld__state');
        if (stopped) state.innerHTML = GLYPH.warning;
        state.append(words);
        setClass(node, 'on-stats-bld--stopped', stopped);
        setClass(node, 'on-stats-bld--site', building.state.kind === 'site');
        node.append(name, state);
        setTip(node, `${building.status}. ${copy.buildingTip}`);
        onPress(node, (event) => deps.onBuilding(building.id, event));
        return node;
      },
    };
  };

  const producerNodes = (live: readonly LiveBuilding[]): KeyedNode[] => {
    if (live.length === 0) return [];
    const list = producerList(
      live,
      (type) => naming.buildingLabel(type) ?? `#${type}`,
      (name, number) => formatMessage(copy.producerNumbered, { name, number: formatNumber(number) }),
    );
    if (list.kind === 'rows') return list.rows.map((row) => buildingRow(row, false));
    const nodes: KeyedNode[] = [];
    for (const group of list.groups) {
      const [only] = group.rows;
      if (group.rows.length === 1 && only !== undefined) {
        nodes.push(buildingRow(only, false));
        continue;
      }
      const open = expanded.has(group.type);
      const stopped = group.rows.some((row) => isStopped(row.building.state));
      const words = formatMessage(copy.groupWorking, { working: group.working, total: group.rows.length });
      nodes.push({
        key: `t${group.type}`,
        shows: [open, group.name, words, stopped].join('|'),
        build: () => {
          const node = button('on-stats-bld on-stats-bld--group', GLYPH.down);
          node.setAttribute('aria-expanded', String(open));
          const name = element('span', 'on-stats-bld__name');
          write(name, group.name);
          const state = element('span', 'on-stats-bld__state');
          if (stopped) state.innerHTML = GLYPH.warning;
          state.append(words);
          setClass(node, 'on-stats-bld--stopped', stopped);
          node.append(name, state);
          setTip(node, copy.expand);
          node.addEventListener('click', () => {
            if (!expanded.delete(group.type)) expanded.add(group.type);
            if (links !== null) writeProducers(links);
          });
          return node;
        },
      });
      if (open) nodes.push(...group.rows.map((row) => buildingRow(row, true)));
    }
    return nodes;
  };

  /** The houses that make the good with their states, then the jobs that gather it elsewhere. */
  const writeProducers = (goodLinks: GoodLinks): void => {
    const live = deps.buildings.states(goodLinks.producers);
    const nodes = [
      ...producerNodes(live),
      ...goodLinks.gatherers.map((job) =>
        figure(
          `j${job}`,
          naming.jobLabel(job) ?? `#${job}`,
          `${COUNT_GLYPH}${formatNumber(deps.peopleIn(job))}`,
          '',
        ),
      ),
    ];
    if (nodes.length === 0) {
      nodes.push({
        key: 'none',
        shows: '',
        build: () => {
          const none = element('p', 'on-stats-good__none');
          write(none, copy.producersNone);
          return none;
        },
      });
    }
    lists.producers.write(nodes);
  };

  /** A consuming building type's row: a press shows its next building, as a producer's row shows its own. */
  const consumerRow = (type: number, count: number): KeyedNode => {
    const label = naming.buildingLabel(type) ?? `#${type}`;
    return {
      key: `t${type}`,
      shows: [label, count].join('|'),
      build: () => {
        const node = button('on-stats-bld');
        const name = element('span', 'on-stats-bld__name');
        write(name, label);
        const amount = element('span', 'on-stats-bld__state');
        write(amount, `${COUNT_GLYPH}${formatNumber(count)}`);
        node.append(name, amount);
        setTip(node, count > 1 ? copy.consumerTipMany : copy.buildingTip);
        onPress(node, (event) => {
          const ids = deps.buildings
            .states([type])
            .map((building) => building.id)
            .sort((a, b) => a - b);
          const last = lastConsumer.get(type);
          const next = ids.find((id) => last !== undefined && id > last) ?? ids[0];
          if (next === undefined) return;
          lastConsumer.set(type, next);
          deps.onBuilding(next, event);
        });
        return node;
      },
    };
  };

  const writeConsumers = (view: GoodPanelView, goodLinks: GoodLinks): void => {
    const counts = deps.buildings.counts(goodLinks.consumers);
    const owned = goodLinks.consumers
      .map((type) => ({ type, count: counts.get(type) ?? 0 }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count);
    const rate = view.row.flow === null ? NO_FIGURE : formatRate(view.row.flow.consumed);
    // Food has no consuming house: the people eat it.
    const total = goodLinks.eaten && owned.length === 0 ? copy.eaten : copy.usedTotal;
    lists.consumers.write([
      figure('total', total, formatMessage(copy.perMinute, { rate }), ' on-stats-use--total'),
      ...owned.map(({ type, count }) => consumerRow(type, count)),
      ...(goodLinks.buildsWith ? [figure('construction', copy.construction, '', '')] : []),
    ]);
  };

  const live = (): void => {
    if (current === null || links === null) return;
    writeProducers(links);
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
        allLinks.clear();
        lastConsumer.clear();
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
          { id: 'used', label: copy.used, values: view.consumed, colour: USED_COLOUR, dash: USED_DASH },
        ],
        nowTick: view.nowTick,
        rangeMinutes,
      });
      if (links !== null) writeChain(view, links);
      live();
    },
    live,
    fit() {
      const width = root.clientWidth > 0 ? root.clientWidth - CHART_INSET_W : CHART_W;
      const low = root.clientHeight > 0 && root.clientHeight < LOW_PANEL_BELOW;
      stockChart.fit(width, low ? LOW_CHART_H : STOCK_CHART_H);
      flowChart.fit(width, low ? LOW_CHART_H : FLOW_CHART_H);
    },
  };
}
