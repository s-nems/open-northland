import {
  button,
  element,
  isDisabled,
  setAttribute,
  setHidden,
  setTip,
  write,
} from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../i18n/index.js';
import { createPopover, type Popover } from '../../controls/popover.js';
import { keyboardFocusWithin } from '../../controls/walk.js';
import {
  DRAWS_FROM_ZOOM,
  GROUND_WASH_PARTNER,
  type LegendSign,
  VIEW_LAYERS,
  type ViewLayerId,
} from '../../layers/catalogue.js';
import type { HeightRange } from '../../layers/land-heights.js';
import { mouseGlyph } from '../glyphs.js';
import { FLAT_VIEW_LETTER, GRID_LETTER } from '../keys.js';
import { LAYER_GLYPH } from './glyphs.js';
import { createLegend } from './legend.js';

const STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };

/** The layers a key of the shell switches, by the key's printed letter. */
const LAYER_KEYS: Readonly<Partial<Record<ViewLayerId, string>>> = {
  flat: FLAT_VIEW_LETTER.toUpperCase(),
  grid: `Ctrl + ${GRID_LETTER.toUpperCase()}`,
};

/** A toggle further than this outside the strip's box is out of sight. */
const SIGHT_TOLERANCE_PX = 0.5;

export interface ViewBar {
  /** The legend of the layers that are on, for the view's top right corner. */
  readonly legend: HTMLElement;
  /** The button that opens `list`, shown while some toggle has no room. */
  readonly more: HTMLButtonElement;
  /** Every layer by name, the ones the bar has no room for among them. */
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
  /** Whether the wheel over the map sizes the armed brush rather than zooming. */
  wheelSizes(): boolean;
  /** Put `control` before the wheel toggle, walked with the arrows while it shows; what it gives shows
   *  or hides it. */
  addControl(control: HTMLButtonElement): (shown: boolean) => void;
  dispose(): void;
}

export interface ViewBarDeps {
  readonly words: EditorMessages['shell'];
  /** The status bar's place for the layers' group, which this fills. */
  readonly bar: HTMLElement;
  /** The editor's frame, which the list keeps inside. */
  readonly frame: HTMLElement;
  /** The map view, whose width folds the legend. */
  readonly view: HTMLElement;
  /** The ends of the „Wysokości” wash as they stand. */
  readonly heights: () => HeightRange;
  readonly onLayer: (layer: ViewLayerId, on: boolean) => void;
  /** The see-through view's key as the player bound it in the game, as the keyboard prints it. */
  readonly seeThroughKey: string;
  /** Whether the wheel sizes the brush as the editor opens; the toggle switching it calls `onWheel`. */
  readonly wheelSizes: boolean;
  readonly onWheel: (sizes: boolean) => void;
}

/**
 * The view bar „Widok” on the status bar: an icon toggle per layer, one tab stop walked with the
 * arrows. A toggle the bar has no room for, the last of the bar's order first, wraps out of sight and
 * leaves the tab order and the walk; a button counting them then lists every layer by name. After
 * them the wheel toggle, which gives the wheel over the map to the armed brush's size in place of the
 * zoom. Layers are kept for the session, the wheel by the caller, and the legend shows the rows of the
 * layers on.
 */
export function createViewBar(deps: ViewBarDeps): ViewBar {
  const { words, bar } = deps;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.viewLabel);
  const strip = element('div', 'editor-viewbar__strip');
  const more = button('on-button editor-viewbar__more');
  more.setAttribute('aria-haspopup', 'dialog');
  setHidden(more, true);
  const wheel = button('on-button editor-viewbar__layer editor-viewbar__wheel', mouseGlyph('wheel'));
  wheel.setAttribute('aria-label', words.wheel.name);
  let wheelSizes = deps.wheelSizes;
  const showWheel = (): void => {
    setAttribute(wheel, 'aria-pressed', String(wheelSizes));
    setTip(wheel, wheelSizes ? words.wheel.sizes : words.wheel.zooms);
  };
  showWheel();
  wheel.addEventListener('click', () => {
    wheelSizes = !wheelSizes;
    showWheel();
    deps.onWheel(wheelSizes);
  });
  bar.append(strip, more, wheel);
  // At the frame's end: the toolbar takes the arrows of its own.
  const list = createPopover(deps.frame, more, 'editor-viewbar__list', words.layersAll, { host: deps.frame });
  const legend = createLegend(words, deps.heights, deps.view);
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  const on = new Set<ViewLayerId>();
  const layerKeys: Readonly<Partial<Record<ViewLayerId, string>>> = {
    ...LAYER_KEYS,
    seeThrough: deps.seeThroughKey,
  };

  /** What a layer draws. */
  const tipOf = (layer: ViewLayerId): string => {
    const from = DRAWS_FROM_ZOOM[layer];
    return formatMessage(words.layers[layer].tip, from === undefined ? {} : { zoom: percent.format(from) });
  };
  /** A layer's control, a toggle or a row of the list: its glyph, its key and its state. */
  const control = (layer: ViewLayerId, className: string): HTMLButtonElement => {
    const made = button(className, LAYER_GLYPH[layer]);
    made.dataset.layer = layer;
    const key = layerKeys[layer];
    if (key !== undefined) made.setAttribute('aria-keyshortcuts', key);
    setAttribute(made, 'aria-pressed', 'false');
    made.addEventListener('click', () => {
      if (!isDisabled(made)) setLayer(layer, !on.has(layer));
    });
    return made;
  };
  const toggles = VIEW_LAYERS.map((layer) => {
    const toggle = control(layer, 'on-button editor-viewbar__layer');
    toggle.setAttribute('aria-label', words.layers[layer].name);
    strip.append(toggle);
    return toggle;
  });
  const rows = VIEW_LAYERS.map((layer) => {
    const row = control(layer, 'editor-viewbar__row');
    const name = element('span', 'editor-viewbar__name');
    write(name, words.layers[layer].name);
    row.append(name);
    const key = layerKeys[layer];
    if (key !== undefined) {
      const letter = element('kbd', 'editor-viewbar__key');
      write(letter, key);
      row.append(letter);
    }
    list.body.append(row);
    return row;
  });
  const showTips = (): void => {
    for (const [at, layer] of VIEW_LAYERS.entries()) {
      const name = words.layers[layer].name;
      const key = layerKeys[layer];
      const tip = tipOf(layer);
      const toggle = toggles[at];
      if (toggle !== undefined)
        setTip(
          toggle,
          key === undefined
            ? formatMessage(words.layerTip, { name, tip })
            : formatMessage(words.layerKeyTip, { name, key, tip }),
        );
      const row = rows[at];
      if (row !== undefined) setTip(row, tip);
    }
  };
  showTips();

  /** Controls a caller added before the wheel toggle. */
  const added: HTMLButtonElement[] = [];
  /** The bar's controls in sight, which the arrows walk: the toggles it has room for, then the list's,
   *  the added ones that show and the wheel. */
  const walked = (): HTMLButtonElement[] => [
    ...toggles.filter((toggle) => !toggle.inert),
    ...(more.hidden ? [] : [more]),
    ...added.filter((control) => !control.hidden),
    wheel,
  ];
  const holdTabStop = (stop: HTMLButtonElement | undefined): void => {
    for (const control of [...toggles, more, ...added, wheel]) control.tabIndex = control === stop ? 0 : -1;
  };
  /** A toggle any part of which lies outside the strip, wrapped onto its hidden line or past its edge,
   *  has no room: it leaves the tab order and the walk, the keyboard on it goes to the list's button,
   *  and that button counts the toggles out of sight. */
  const fit = (): void => {
    const box = strip.getBoundingClientRect();
    const focused = document.activeElement;
    let hidden = 0;
    for (const toggle of toggles) {
      const at = toggle.getBoundingClientRect();
      toggle.inert =
        at.top >= box.bottom - SIGHT_TOLERANCE_PX ||
        at.left < box.left - SIGHT_TOLERANCE_PX ||
        at.right > box.right + SIGHT_TOLERANCE_PX;
      if (toggle.inert) hidden++;
    }
    setHidden(more, hidden === 0);
    if (hidden > 0) {
      const count = formatMessage(words.layersMore, { count: hidden });
      write(more, count);
      more.setAttribute('aria-label', `${count}. ${words.layersAll}`);
      setTip(more, words.layersAll);
    }
    if (focused instanceof HTMLButtonElement && toggles.includes(focused) && focused.inert) more.focus();
    const shown = walked();
    holdTabStop(shown.find((control) => control.tabIndex === 0) ?? shown[0]);
  };
  const observer = new ResizeObserver(fit);
  observer.observe(strip);
  // A toggle the mouse focused leaves the arrows to the map.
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
    wheelSizes: () => wheelSizes,
    addControl(control) {
      added.push(control);
      wheel.before(control);
      control.tabIndex = -1;
      return (shown) => {
        setHidden(control, !shown);
        // A hidden control hands the bar's tab stop to the first in sight.
        if (!shown && control.tabIndex === 0) holdTabStop(walked()[0]);
      };
    },
    dispose() {
      observer.disconnect();
      legend.dispose();
      list.dispose();
    },
  };
}
