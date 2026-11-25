import { button, element, setAttribute, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../i18n/index.js';
import { GRID_FROM_ZOOM, HEIGHT_NUMBERS_FROM_ZOOM, VIEW_LAYERS, type ViewLayerId } from '../layers/index.js';

const NEXT_KEY = 'ArrowRight';
const PREVIOUS_KEY = 'ArrowLeft';

/** The zoom a layer's legend names: from which zoom the layer draws its outlines or numbers. */
const LEGEND_ZOOM: Readonly<Record<ViewLayerId, number | null>> = {
  grid: GRID_FROM_ZOOM,
  heights: HEIGHT_NUMBERS_FROM_ZOOM,
  flat: null,
};

export interface ViewBar {
  readonly element: HTMLElement;
  /** The legend under the bar: one row per layer that is on. */
  readonly legend: HTMLElement;
  toggle(layer: ViewLayerId): void;
}

/**
 * The view bar „Widok” over the map (UI.md "Map view"): a toggle per layer, one tab stop walked with the
 * arrows, and the legend of the layers that are on. Layers are kept for the session.
 */
export function createViewBar(
  words: EditorMessages['shell'],
  onLayer: (layer: ViewLayerId, on: boolean) => void,
): ViewBar {
  const bar = element('div', 'editor-viewbar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.viewLabel);
  const title = element('span', 'editor-viewbar__title');
  write(title, words.view);
  bar.append(title);
  const legend = element('ul', 'editor-legend');
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  const zoomWords = (layer: ViewLayerId): Record<string, string> => {
    const zoom = LEGEND_ZOOM[layer];
    return zoom === null ? {} : { zoom: percent.format(zoom) };
  };
  const on = new Set<ViewLayerId>();
  const toggles = VIEW_LAYERS.map((layer, index) => {
    const toggle = button('on-button editor-viewbar__layer');
    write(toggle, words.layers[layer].name);
    setTip(toggle, formatMessage(words.layers[layer].tip, zoomWords(layer)));
    setAttribute(toggle, 'aria-pressed', 'false');
    toggle.tabIndex = index === 0 ? 0 : -1;
    toggle.addEventListener('click', () => toggleLayer(layer));
    bar.append(toggle);
    return toggle;
  });
  bar.addEventListener('keydown', (event) => {
    const step = event.key === NEXT_KEY ? 1 : event.key === PREVIOUS_KEY ? -1 : 0;
    const focused = document.activeElement;
    const at = focused instanceof HTMLButtonElement ? toggles.indexOf(focused) : -1;
    if (step === 0 || at < 0) return;
    // The arrows walk the bar here, not the map.
    event.preventDefault();
    const next = toggles[(at + step + toggles.length) % toggles.length];
    if (next === undefined) return;
    for (const toggle of toggles) toggle.tabIndex = toggle === next ? 0 : -1;
    next.focus();
  });
  const showLegend = (): void => {
    legend.replaceChildren(
      ...VIEW_LAYERS.filter((layer) => on.has(layer)).map((layer) => {
        const row = element('li', 'editor-legend__row');
        row.dataset.layer = layer;
        const sign = element('i', 'editor-legend__sign');
        sign.setAttribute('aria-hidden', 'true');
        const text = element('span', '');
        write(text, formatMessage(words.layers[layer].legend, zoomWords(layer)));
        row.append(sign, text);
        return row;
      }),
    );
    setHidden(legend, on.size === 0);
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
  return { element: bar, legend, toggle: toggleLayer };
}
