import {
  createStatChart,
  type StatChart,
  type StatChartData,
  type StatChartSpec,
} from './chart/stat-chart.js';

/** Design px of a chart's width before its tab is laid out. */
export const SHEET_CHART_W = 632;

/** A tab's chart drawn at the size its tab lays it out at: a new size draws it afresh from the last data. */
export interface FittedChart {
  readonly element: HTMLElement;
  update(data: StatChartData): void;
  /** Design px the chart takes now; the same size again draws nothing. */
  fit(width: number, height: number): void;
  /** Dim every line but one series' line; kept across a new size. */
  focus(seriesId: string | null): void;
  dispose(): void;
}

export function createFittedChart(
  spec: Omit<StatChartSpec, 'width' | 'height'>,
  width: number,
  height: number,
): FittedChart {
  const host = document.createElement('div');
  host.className = 'on-stats-chart';
  let size = { width, height };
  let data: StatChartData | null = null;
  let focused: string | null = null;
  const toggles = new Map<string, boolean>();
  const make = (): StatChart => createStatChart({ ...spec, ...size, toggles });
  let chart = make();
  host.append(chart.element);
  return {
    element: host,
    update(next) {
      data = next;
      chart.update(next);
    },
    fit(nextWidth, nextHeight) {
      if (nextWidth <= 0 || (nextWidth === size.width && nextHeight === size.height)) return;
      size = { width: nextWidth, height: nextHeight };
      const fresh = make();
      chart.element.replaceWith(fresh.element);
      chart.dispose();
      chart = fresh;
      if (data !== null) chart.update(data);
      chart.focus(focused);
    },
    focus(seriesId) {
      focused = seriesId;
      chart.focus(seriesId);
    },
    dispose() {
      chart.dispose();
      host.remove();
    },
  };
}
