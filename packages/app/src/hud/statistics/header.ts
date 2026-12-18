import { formatNumber, messages } from '@open-northland/i18n';
import type { HudModel } from '@open-northland/render';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, onPress, setClass, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { summaryPopulation } from '../summary/model.js';
import type { SeatStatistics } from './reads.js';

/** The seat's homes in families: how many live in them and how many they take. */
export interface HomesFigure {
  readonly housed: number;
  readonly capacity: number;
}

/** The header's figures. People are live off the tick's HUD model; homes come from the latest sample. */
export interface HeaderFigures {
  readonly population: number;
  readonly idle: number;
  readonly soldiers: number;
  readonly homes: HomesFigure | null;
}

/** The people figures of the tick's model: everyone, the grown men without a trade, the fighters. */
export function livePeople(model: HudModel): Omit<HeaderFigures, 'homes'> {
  const people = summaryPopulation(model);
  return { population: model.population, idle: people.civilians, soldiers: people.soldiers };
}

/** The homes at the read's last sample; null before the first one. */
export function homesOf(stats: SeatStatistics): HomesFigure | null {
  const { totals } = stats.history;
  const housed = totals.housedFamilies.at(-1);
  const capacity = totals.housingFamilies.at(-1);
  return housed === undefined || capacity === undefined ? null : { housed, capacity };
}

/** Every family place taken: the next family has nowhere to move. */
export function homesFull(homes: HomesFigure): boolean {
  return homes.capacity > 0 && homes.housed >= homes.capacity;
}

export interface HeaderActions {
  /** The idle figure was pressed; the event tells the residents window's gesture. */
  readonly onIdle: (event: MouseEvent) => void;
  readonly onSoldiers: () => void;
  readonly onHomes: () => void;
}

export interface StatisticsHeader {
  readonly element: HTMLElement;
  update(figures: HeaderFigures): void;
}

/** The strip under the tabs: population, homes, idle men and soldiers, the last three pressable. */
export function createStatisticsHeader(actions: HeaderActions): StatisticsHeader {
  const copy = messages().hud.statisticsWindow;
  const root = element('div', 'on-stats-head');
  const figure = (
    label: string,
    pressable: boolean,
  ): { readonly node: HTMLElement; readonly value: HTMLElement; readonly warn: HTMLElement } => {
    const node = pressable ? button('on-stats-head__item') : element('span', 'on-stats-head__item');
    const caption = element('span', 'on-stats-head__label');
    write(caption, label);
    const warn = element('span', 'on-stats-head__warn', GLYPH.warning);
    warn.hidden = true;
    const value = element('b', 'on-stats-head__value');
    node.append(caption, warn, value);
    root.append(node);
    return { node, value, warn };
  };
  const population = figure(copy.population, false);
  const homes = figure(copy.homes, true);
  const idle = figure(copy.idle, true);
  const soldiers = figure(copy.soldiers, true);
  setTip(idle.node, copy.idleTip);
  setTip(soldiers.node, copy.soldiersTip);
  onPress(idle.node, actions.onIdle);
  homes.node.addEventListener('click', actions.onHomes);
  soldiers.node.addEventListener('click', actions.onSoldiers);

  return {
    element: root,
    update(figures) {
      write(population.value, formatNumber(figures.population));
      write(idle.value, formatNumber(figures.idle));
      write(soldiers.value, formatNumber(figures.soldiers));
      setHidden(homes.node, figures.homes === null);
      if (figures.homes === null) return;
      const full = homesFull(figures.homes);
      write(homes.value, `${formatNumber(figures.homes.housed)} / ${formatNumber(figures.homes.capacity)}`);
      setHidden(homes.warn, !full);
      setClass(homes.node, 'on-stats-head__item--problem', full);
      setTip(homes.node, full ? copy.homesFull : copy.homesTip);
    },
  };
}
