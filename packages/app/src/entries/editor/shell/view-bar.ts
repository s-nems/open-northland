import { MIN_START_GAP_HEXES } from '@open-northland/editor/players';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../i18n/index.js';
import {
  AMOUNTS_FROM_ZOOM,
  GRID_FROM_ZOOM,
  GROUND_WASH_PARTNER,
  HEIGHT_NUMBERS_FROM_ZOOM,
  HEX_MARKS_FROM_ZOOM,
  HEX_WASH,
  LEGEND_ROWS,
  type LegendSign,
  OWNER_NUMBERS_FROM_ZOOM,
  TAKEN_RIM,
  TINT_MARKS_FROM_ZOOM,
  VIEW_LAYERS,
  type ViewLayerId,
  type Wash,
} from '../layers/catalogue.js';
import type { HeightRange } from '../layers/heights.js';
import { keyboardFocusWithin } from './keys.js';

const STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const BYTE = 0xff;
const HEX_DIGITS = 6;
const LEGEND_ROWS_ID = 'editor-legend-rows';

function cssColour(colour: number): string {
  return `#${colour.toString(16).padStart(HEX_DIGITS, '0')}`;
}

function cssWash({ colour, alpha }: Wash): string {
  return `rgb(${(colour >> RED_SHIFT) & BYTE} ${(colour >> GREEN_SHIFT) & BYTE} ${colour & BYTE} / ${alpha})`;
}

export interface ViewBar {
  /** The bar with its legend under it. */
  readonly element: HTMLElement;
  /** One row per layer that is on. */
  readonly legend: HTMLElement;
  toggle(layer: ViewLayerId): void;
  /** Switch `layer` on or off, as its toggle does. */
  set(layer: ViewLayerId, on: boolean): void;
  isOn(layer: ViewLayerId): boolean;
  /** The view's zoom, which a legend names while its layer waits for a closer one. */
  setZoom(scale: number): void;
  /** The rows of what the open stage draws on the map itself, after the layers' rows; none to clear. */
  setStageRows(signs: readonly LegendSign[]): void;
  /** `layer`'s legend rows in place of its own; null gives its own back. */
  setLayerRows(layer: ViewLayerId, signs: readonly LegendSign[] | null): void;
  dispose(): void;
}

/**
 * The view bar „Widok” over the map (UI.md "Map view"): a toggle per layer, one tab stop walked with the
 * arrows, and the legend of the layers that are on, which a button folds. Layers and the fold are kept
 * for the session; until the author folds or opens the legend, it is folded in a narrow view
 * (`data-narrow`). `heights` is the map's lowest and highest height, the ends of the „Wysokości” wash.
 */
export function createViewBar(
  words: EditorMessages['shell'],
  heights: HeightRange,
  view: HTMLElement,
  onLayer: (layer: ViewLayerId, on: boolean) => void,
): ViewBar {
  const bar = element('div', 'editor-viewbar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.viewLabel);
  const title = element('span', 'editor-viewbar__title');
  write(title, words.view);
  bar.append(title);
  const legend = element('div', 'editor-legend');
  const head = button('editor-legend__head');
  write(head, words.legendTitle);
  const rowList = element('ul', 'editor-legend__rows');
  rowList.id = LEGEND_ROWS_ID;
  head.setAttribute('aria-controls', LEGEND_ROWS_ID);
  // A screen reader hears the rows a layer or the zoom changes.
  rowList.setAttribute('aria-live', 'polite');
  legend.append(head, rowList);
  // The signs take the colours the layers draw with.
  for (const [state, wash] of Object.entries(HEX_WASH))
    legend.style.setProperty(`--editor-hex-${state}`, cssWash(wash));
  legend.style.setProperty('--editor-taken-rim', cssColour(TAKEN_RIM));
  /** Whether the author folded the legend; null follows the view's width. */
  let folded: boolean | null = null;
  const showFold = (): void => {
    const shut = folded ?? 'narrow' in view.dataset;
    setHidden(rowList, shut);
    setAttribute(head, 'aria-expanded', String(!shut));
    setTip(head, shut ? words.legendShow : words.legendHide);
  };
  head.addEventListener('click', () => {
    folded = head.getAttribute('aria-expanded') === 'true';
    showFold();
  });
  const observer = new ResizeObserver(showFold);
  observer.observe(view);
  const dock = element('div', 'editor-viewdock');
  dock.append(bar, legend);
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  /** The layers that draw their outlines, marks or numbers only from a zoom, and what their legend says
   *  until then. */
  const waits: Readonly<Partial<Record<ViewLayerId, { readonly from: number; readonly later: string }>>> = {
    grid: { from: GRID_FROM_ZOOM, later: words.layers.grid.later },
    heights: { from: HEIGHT_NUMBERS_FROM_ZOOM, later: words.layers.heights.later },
    amounts: { from: AMOUNTS_FROM_ZOOM, later: words.layers.amounts.later },
    tints: { from: TINT_MARKS_FROM_ZOOM, later: words.layers.tints.later },
    walk: { from: HEX_MARKS_FROM_ZOOM, later: words.layers.walk.later },
    occupied: { from: GRID_FROM_ZOOM, later: words.layers.occupied.later },
    owners: { from: OWNER_NUMBERS_FROM_ZOOM, later: words.layers.owners.later },
  };
  const on = new Set<ViewLayerId>();
  /** The layers whose legend rows stand in place of their own. */
  const rowsInstead = new Map<ViewLayerId, readonly LegendSign[]>();
  let scale = 1;
  /** The legend's rows as last drawn; null before the first draw. */
  let shownLegend: string | null = null;

  const toggles = VIEW_LAYERS.map((layer, index) => {
    const toggle = button('on-button editor-viewbar__layer');
    toggle.dataset.layer = layer;
    write(toggle, words.layers[layer].name);
    const from = waits[layer]?.from;
    setTip(
      toggle,
      formatMessage(words.layers[layer].tip, from === undefined ? {} : { zoom: percent.format(from) }),
    );
    setAttribute(toggle, 'aria-pressed', 'false');
    toggle.tabIndex = index === 0 ? 0 : -1;
    toggle.addEventListener('click', () => toggleLayer(layer));
    bar.append(toggle);
    return toggle;
  });
  // A toggle the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(bar);
  bar.addEventListener('keydown', (event) => {
    const step = STEP_KEYS[event.key];
    const focused = document.activeElement;
    const at = focused instanceof HTMLButtonElement ? toggles.indexOf(focused) : -1;
    if (step === undefined || at < 0 || !keyboardFocused(event)) return;
    event.preventDefault();
    const next = toggles[(at + step + toggles.length) % toggles.length];
    if (next === undefined) return;
    for (const toggle of toggles) toggle.tabIndex = toggle === next ? 0 : -1;
    next.focus();
  });

  /** A layer's legend rows, and while the layer waits for a closer zoom, a note from which zoom it draws:
   *  a row without a sign. */
  const legendOf = (layer: ViewLayerId): { readonly sign: string | null; readonly text: string }[] => {
    const rows: { readonly sign: string | null; readonly text: string }[] = (
      rowsInstead.get(layer) ?? LEGEND_ROWS[layer]
    ).map((sign) => ({
      sign,
      text: formatMessage(words.legend[sign], { low: heights.low, high: heights.high }),
    }));
    const wait = waits[layer];
    if (wait === undefined || scale >= wait.from) return rows;
    const zooms = { zoom: percent.format(wait.from), now: percent.format(scale) };
    return [...rows, { sign: null, text: formatMessage(wait.later, zooms) }];
  };
  let stageRows: readonly LegendSign[] = [];
  const showLegend = (): void => {
    const rows = [
      ...VIEW_LAYERS.filter((layer) => on.has(layer)).flatMap(legendOf),
      ...stageRows.map((sign) => ({
        sign,
        text: formatMessage(words.legend[sign], { gap: MIN_START_GAP_HEXES }),
      })),
    ];
    const key = rows.map(({ sign, text }) => `${sign}:${text}`).join('\n');
    if (key === shownLegend) return;
    shownLegend = key;
    rowList.replaceChildren(
      ...rows.map(({ sign, text }) => {
        const row = element(
          'li',
          sign === null ? 'editor-legend__row editor-legend__note' : 'editor-legend__row',
        );
        const words = element('span', '');
        write(words, text);
        if (sign === null) {
          row.append(words);
          return row;
        }
        row.dataset.sign = sign;
        const mark = element('i', 'editor-legend__sign');
        mark.setAttribute('aria-hidden', 'true');
        row.append(mark, words);
        return row;
      }),
    );
    setHidden(legend, rows.length === 0);
  };
  const setLayer = (layer: ViewLayerId, next: boolean): void => {
    if (on.has(layer) === next) return;
    // Two layers that colour the ground take turns.
    const partner = GROUND_WASH_PARTNER[layer];
    if (next && partner !== undefined) setLayer(partner, false);
    if (next) on.add(layer);
    else on.delete(layer);
    const toggle = toggles[VIEW_LAYERS.indexOf(layer)];
    if (toggle !== undefined) setAttribute(toggle, 'aria-pressed', String(next));
    showLegend();
    onLayer(layer, next);
  };
  const toggleLayer = (layer: ViewLayerId): void => setLayer(layer, !on.has(layer));
  showLegend();
  showFold();
  return {
    element: dock,
    legend,
    toggle: toggleLayer,
    set: setLayer,
    isOn: (layer) => on.has(layer),
    setZoom(next) {
      scale = next;
      showLegend();
    },
    setStageRows(signs) {
      stageRows = signs;
      showLegend();
    },
    setLayerRows(layer, signs) {
      if (signs === null) rowsInstead.delete(layer);
      else rowsInstead.set(layer, signs);
      showLegend();
    },
    dispose: () => observer.disconnect(),
  };
}
