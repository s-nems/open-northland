import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { StatChartData, StatChartSpec } from './chart/stat-chart.js';
import { createFittedChart, SHEET_CHART_W } from './fitted-chart.js';
import { createRangePicker } from './range-picker.js';
import type { StatisticsRange } from './reads.js';

/** Design px of an in-game chart: low in a short window, else its share of the tab within bounds, in
 *  steps so a resize redraws it seldom. */
const LOW_CHART_H = 104;
const CHART_MIN_H = 120;
const CHART_MAX_H = 260;
const CHART_STEP_H = 10;
/** Design px of a tab under which its chart is low: a window under about 640 px. */
const LOW_TAB_BELOW = 500;
/** Design px of a tab under which its chart folds away behind the head's button, so the tables keep
 *  their rows: a sheet under about 300 px, as at a large UI scale. */
const FOLDED_TAB_BELOW = 284;

/** The chart height a tab of `tabHeight` design px gives a chart that takes `share` of it. */
export function chartHeightFor(tabHeight: number, share: number): number {
  if (tabHeight < LOW_TAB_BELOW) return LOW_CHART_H;
  const wanted = Math.round((tabHeight * share) / CHART_STEP_H) * CHART_STEP_H;
  return Math.min(CHART_MAX_H, Math.max(CHART_MIN_H, wanted));
}

/** Whether a tab of `tabHeight` design px folds its chart away until the player opens it. */
export function chartFolds(tabHeight: number): boolean {
  return tabHeight > 0 && tabHeight < FOLDED_TAB_BELOW;
}

/** A tab's chart under its section head: the title left, the tab's own figures after it, the range
 *  right. Every tab with a chart lays it out this way. */
export interface ChartSection {
  /** The head row and the chart, in order, for the tab to place. */
  readonly head: HTMLElement;
  readonly chart: HTMLElement;
  /** The head's room between the title and the range, for figures that belong to the chart. */
  readonly figures: HTMLElement;
  update(data: StatChartData, shown: StatisticsRange, nowTick: number): void;
  /** Lay out for a tab of `width` x `tabHeight` design px. */
  fit(width: number, tabHeight: number): void;
  /** Leave the head and the chart out, as a tab with nothing to chart does. */
  hide(hidden: boolean): void;
  dispose(): void;
}

export interface ChartSectionSpec {
  readonly title: string;
  readonly chart: Omit<StatChartSpec, 'width' | 'height' | 'label'>;
  /** The share of the tab's height the chart takes. */
  readonly share: number;
  readonly pickRange: (range: StatisticsRange) => void;
}

export function createChartSection(spec: ChartSectionSpec): ChartSection {
  const copy = messages().hud.statisticsWindow;
  const head = element('div', 'on-stats-section-head');
  const title = element('h4', 'on-stats-title');
  write(title, spec.title);
  const figures = element('div', 'on-stats-section-head__figures');
  const unfold = button('on-round on-stats-unfold', GLYPH.chart);
  setAttribute(unfold, 'aria-pressed', 'false');
  unfold.setAttribute('aria-label', copy.showChart);
  setTip(unfold, copy.showChart);
  unfold.hidden = true;
  const range = createRangePicker(spec.pickRange);
  head.append(title, figures, unfold, range.element);
  const chart = createFittedChart({ ...spec.chart, label: spec.title }, SHEET_CHART_W, LOW_CHART_H);

  let hidden = false;
  let folds = false;
  let unfolded = false;
  const show = (): void => {
    setHidden(head, hidden);
    setHidden(chart.element, hidden || (folds && !unfolded));
    unfold.hidden = !folds;
    setAttribute(unfold, 'aria-pressed', String(unfolded));
  };
  unfold.addEventListener('click', () => {
    unfolded = !unfolded;
    show();
  });

  return {
    head,
    chart: chart.element,
    figures,
    update(data, shown, nowTick) {
      range.update(shown, nowTick);
      chart.update(data);
    },
    fit(width, tabHeight) {
      const next = chartFolds(tabHeight);
      if (next !== folds) {
        folds = next;
        show();
      }
      chart.fit(Math.round(width), chartHeightFor(tabHeight, spec.share));
    },
    hide(next) {
      hidden = next;
      show();
    },
    dispose() {
      chart.dispose();
    },
  };
}
