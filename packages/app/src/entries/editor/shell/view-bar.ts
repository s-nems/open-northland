import { button, element, setAttribute, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../i18n/index.js';
import {
  GRID_FROM_ZOOM,
  HEIGHT_NUMBERS_FROM_ZOOM,
  HEX_MARKS_FROM_ZOOM,
  HEX_WASH,
  LEGEND_ROWS,
  OWNER_NUMBERS_FROM_ZOOM,
  TAKEN_RIM,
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
  /** The view's zoom, which a legend names while its layer waits for a closer one. */
  setZoom(scale: number): void;
}

/**
 * The view bar „Widok” over the map (UI.md "Map view"): a toggle per layer, one tab stop walked with the
 * arrows, and the legend of the layers that are on. Layers are kept for the session. `heights` is the
 * map's lowest and highest height, the ends of the „Wysokości” wash.
 */
export function createViewBar(
  words: EditorMessages['shell'],
  heights: HeightRange,
  onLayer: (layer: ViewLayerId, on: boolean) => void,
): ViewBar {
  const bar = element('div', 'editor-viewbar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.viewLabel);
  const title = element('span', 'editor-viewbar__title');
  write(title, words.view);
  bar.append(title);
  const legend = element('ul', 'editor-legend');
  // The signs take the colours the layers draw with.
  for (const [state, wash] of Object.entries(HEX_WASH))
    legend.style.setProperty(`--editor-hex-${state}`, cssWash(wash));
  legend.style.setProperty('--editor-taken-rim', cssColour(TAKEN_RIM));
  const dock = element('div', 'editor-viewdock');
  dock.append(bar, legend);
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  /** The layers that draw their outlines, marks or numbers only from a zoom, and what their legend says
   *  until then. */
  const waits: Readonly<Partial<Record<ViewLayerId, { readonly from: number; readonly later: string }>>> = {
    grid: { from: GRID_FROM_ZOOM, later: words.layers.grid.later },
    heights: { from: HEIGHT_NUMBERS_FROM_ZOOM, later: words.layers.heights.later },
    walk: { from: HEX_MARKS_FROM_ZOOM, later: words.layers.walk.later },
    occupied: { from: GRID_FROM_ZOOM, later: words.layers.occupied.later },
    owners: { from: OWNER_NUMBERS_FROM_ZOOM, later: words.layers.owners.later },
  };
  const on = new Set<ViewLayerId>();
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
    const rows: { readonly sign: string | null; readonly text: string }[] = LEGEND_ROWS[layer].map(
      (sign) => ({
        sign,
        text: formatMessage(words.legend[sign], { low: heights.low, high: heights.high }),
      }),
    );
    const wait = waits[layer];
    if (wait === undefined || scale >= wait.from) return rows;
    const zooms = { zoom: percent.format(wait.from), now: percent.format(scale) };
    return [...rows, { sign: null, text: formatMessage(wait.later, zooms) }];
  };
  const showLegend = (): void => {
    const rows = VIEW_LAYERS.filter((layer) => on.has(layer)).flatMap(legendOf);
    const key = rows.map(({ sign, text }) => `${sign}:${text}`).join('\n');
    if (key === shownLegend) return;
    shownLegend = key;
    legend.replaceChildren(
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
  const toggleLayer = (layer: ViewLayerId): void => {
    const next = !on.has(layer);
    if (next) on.add(layer);
    else on.delete(layer);
    const toggle = toggles[VIEW_LAYERS.indexOf(layer)];
    if (toggle !== undefined) setAttribute(toggle, 'aria-pressed', String(next));
    showLegend();
    onLayer(layer, next);
  };
  showLegend();
  return {
    element: dock,
    legend,
    toggle: toggleLayer,
    setZoom(next) {
      scale = next;
      showLegend();
    },
  };
}
