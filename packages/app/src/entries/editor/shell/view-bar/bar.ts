import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../i18n/index.js';
import {
  DRAWS_FROM_ZOOM,
  GROUND_WASH_PARTNER,
  type LegendSign,
  VIEW_LAYERS,
  type ViewLayerId,
} from '../../layers/catalogue.js';
import type { HeightRange } from '../../layers/land-heights.js';
import { FLAT_VIEW_LETTER, keyboardFocusWithin } from '../keys.js';
import { createPopover, type Popover } from '../popover.js';
import { LAYER_GLYPH, LAYERS_GLYPH } from './glyphs.js';
import { createLegend } from './legend.js';

const STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };

/** The layers a key of the shell switches, by the key's printed letter. */
const LAYER_KEYS: Readonly<Partial<Record<ViewLayerId, string>>> = { flat: FLAT_VIEW_LETTER.toUpperCase() };

export interface ViewBar {
  /** The legend of the layers that are on, for the view's top right corner. */
  readonly legend: HTMLElement;
  /** The group's last button, which opens `list`. */
  readonly more: HTMLButtonElement;
  /** Every layer by name, the ones the top bar has no room for among them. */
  readonly list: Popover;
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
  /** The ends of the „Wysokości” wash moved: its legend row follows. */
  heightsMoved(): void;
  dispose(): void;
}

export interface ViewBarDeps {
  readonly words: EditorMessages['shell'];
  /** The top bar's place for the layers' group, which this fills. */
  readonly bar: HTMLElement;
  /** The editor's frame, which the list keeps inside. */
  readonly frame: HTMLElement;
  /** The map view, whose width folds the legend. */
  readonly view: HTMLElement;
  /** The ends of the „Wysokości” wash as they stand. */
  readonly heights: () => HeightRange;
  readonly onLayer: (layer: ViewLayerId, on: boolean) => void;
}

/**
 * The view bar „Widok” on the top bar (UI.md "Map view"): an icon toggle per layer, one tab stop walked
 * with the arrows, and a last button listing every layer by name. The toggles the bar has no room for
 * wrap out of sight and leave the walk, the last of the bar's order first; the list still holds them.
 * Layers are kept for the session, and the legend shows the rows of those that are on.
 */
export function createViewBar(deps: ViewBarDeps): ViewBar {
  const { words, bar } = deps;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.viewLabel);
  const strip = element('div', 'editor-viewbar__strip');
  const more = button('on-button editor-viewbar__more', LAYERS_GLYPH);
  more.setAttribute('aria-label', words.layersAll);
  more.setAttribute('aria-haspopup', 'dialog');
  setTip(more, words.layersAll);
  bar.append(strip, more);
  // At the frame's end: the toolbar takes the arrows of its own.
  const list = createPopover(deps.frame, more, 'editor-viewbar__list', words.layersAll, { host: deps.frame });
  const legend = createLegend(words, deps.heights, deps.view);
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  const on = new Set<ViewLayerId>();

  const tipOf = (layer: ViewLayerId): string => {
    const from = DRAWS_FROM_ZOOM[layer];
    return formatMessage(words.layers[layer].tip, from === undefined ? {} : { zoom: percent.format(from) });
  };
  /** A layer's control, a toggle or a row of the list: its glyph, its key and its state. */
  const control = (layer: ViewLayerId, className: string): HTMLButtonElement => {
    const made = button(className, LAYER_GLYPH[layer]);
    made.dataset.layer = layer;
    const key = LAYER_KEYS[layer];
    if (key !== undefined) made.setAttribute('aria-keyshortcuts', key);
    setAttribute(made, 'aria-pressed', 'false');
    made.addEventListener('click', () => setLayer(layer, !on.has(layer)));
    return made;
  };
  const toggles = VIEW_LAYERS.map((layer, index) => {
    const toggle = control(layer, 'on-button editor-viewbar__layer');
    const name = words.layers[layer].name;
    toggle.setAttribute('aria-label', name);
    const key = LAYER_KEYS[layer];
    const tip = tipOf(layer);
    setTip(
      toggle,
      key === undefined
        ? formatMessage(words.layerTip, { name, tip })
        : formatMessage(words.layerKeyTip, { name, key, tip }),
    );
    toggle.tabIndex = index === 0 ? 0 : -1;
    strip.append(toggle);
    return toggle;
  });
  more.tabIndex = -1;
  const rows = VIEW_LAYERS.map((layer) => {
    const row = control(layer, 'editor-viewbar__row');
    const name = element('span', 'editor-viewbar__name');
    write(name, words.layers[layer].name);
    row.append(name);
    const key = LAYER_KEYS[layer];
    if (key !== undefined) {
      const letter = element('kbd', 'editor-viewbar__key');
      write(letter, key);
      row.append(letter);
    }
    setTip(row, tipOf(layer));
    list.body.append(row);
    return row;
  });

  /** The bar's controls in sight, which the arrows walk: the toggles it has room for, then the list's. */
  const walked = (): HTMLButtonElement[] => [...toggles.filter((toggle) => !toggle.inert), more];
  const holdTabStop = (stop: HTMLButtonElement): void => {
    for (const control of [...toggles, more]) control.tabIndex = control === stop ? 0 : -1;
  };
  /** A toggle wrapped onto the strip's hidden line has no room on the bar: it leaves the walk, and the
   *  keyboard on it goes to the list's button. */
  const fit = (): void => {
    const line = toggles[0]?.offsetTop ?? 0;
    const focused = document.activeElement;
    for (const toggle of toggles) toggle.inert = toggle.offsetTop > line;
    if (focused instanceof HTMLButtonElement && focused.inert) more.focus();
    const shown = walked();
    if (!shown.some((control) => control.tabIndex === 0)) holdTabStop(more);
  };
  const observer = new ResizeObserver(fit);
  observer.observe(strip);
  // A toggle the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(bar);
  bar.addEventListener('keydown', (event) => {
    const step = STEP_KEYS[event.key];
    const shown = walked();
    const focused = document.activeElement;
    const at = focused instanceof HTMLButtonElement ? shown.indexOf(focused) : -1;
    if (step === undefined || at < 0 || !keyboardFocused(event)) return;
    event.preventDefault();
    const next = shown[(at + step + shown.length) % shown.length];
    if (next === undefined) return;
    holdTabStop(next);
    next.focus();
  });

  const setLayer = (layer: ViewLayerId, next: boolean): void => {
    if (on.has(layer) === next) return;
    // Two layers that colour the ground take turns.
    const partner = GROUND_WASH_PARTNER[layer];
    if (next && partner !== undefined) setLayer(partner, false);
    if (next) on.add(layer);
    else on.delete(layer);
    const at = VIEW_LAYERS.indexOf(layer);
    for (const shown of [toggles[at], rows[at]])
      if (shown !== undefined) setAttribute(shown, 'aria-pressed', String(next));
    deps.onLayer(layer, next);
    legend.show(on);
  };
  return {
    legend: legend.element,
    more,
    list,
    toggle: (layer) => setLayer(layer, !on.has(layer)),
    set: setLayer,
    isOn: (layer) => on.has(layer),
    setZoom: (scale) => legend.setZoom(scale),
    setStageRows: (signs) => legend.setStageRows(signs),
    setLayerRows: (layer, signs) => legend.setLayerRows(layer, signs),
    heightsMoved: () => legend.show(on),
    dispose() {
      observer.disconnect();
      legend.dispose();
      list.dispose();
    },
  };
}
