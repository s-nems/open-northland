import {
  MINIMAP_LAYERS,
  MINIMAP_MARKER_SIZES,
  type MinimapFilters,
  type MinimapLayer,
} from '@open-northland/client-shell/minimap/filters';
import { messages } from '@open-northland/i18n';
import { MINIMAP_GROUND_MODES } from '@open-northland/render/data';
import { button, element, setAttribute, setTip, write } from '@open-northland/ui/parts/dom';
import { MINIMAP_FILTERS_ICON, MINIMAP_LAYER_ICONS } from '@open-northland/world-view/minimap/icons';
import { type GridLines, rovingGrid } from '../../controls/grid.js';
import { createPopover, type Popover } from '../../controls/popover.js';

/** The game's marker layers the editor's world has: no unit is selected on its minimap. */
export const EDITOR_MINIMAP_LAYERS: readonly MinimapLayer[] = MINIMAP_LAYERS.filter(
  (layer) => layer !== 'selection',
);

export interface MinimapFilterDeps {
  /** The editor's frame, which the list keeps inside. */
  readonly frame: HTMLElement;
  /** The minimap, which the list stands beside so a pick shows on it at once. */
  readonly minimap: HTMLElement;
  readonly filters: MinimapFilters;
  /** A pick changed the filters; they are the view's, never a step of the map. */
  readonly onChange: (filters: MinimapFilters) => void;
}

/** The button and the list it opens, which the shell joins to its popovers. */
export interface MinimapFilterControl {
  readonly button: HTMLButtonElement;
  readonly list: Popover;
  dispose(): void;
}

/** A row of choices of which one is checked, one tab stop the arrows walk. */
function choiceRow<T extends string>(
  values: readonly T[],
  label: string,
  names: Readonly<Record<T, string>>,
  tips: Readonly<Record<T, string>>,
  chosen: () => T,
  choose: (value: T) => void,
): { readonly element: HTMLElement; show(): void } {
  const row = element('div', 'editor-minimap-filters__choices');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  const options = values.map((value) => {
    const option = button('on-button editor-minimap-filters__choice');
    option.setAttribute('role', 'radio');
    write(option, names[value]);
    setTip(option, tips[value]);
    option.addEventListener('click', () => choose(value));
    return option;
  });
  row.append(...options);
  const roving = rovingGrid(row, (): GridLines => [options]);
  return {
    element: row,
    show() {
      for (const [at, option] of options.entries())
        setAttribute(option, 'aria-checked', String(values[at] === chosen()));
      roving.rest();
    },
  };
}

/**
 * „Warstwy minimapy” on the status bar beside the minimap's size: the game minimap's own layers, ground
 * and marker size, in the game's words, as a list beside the minimap. Every layer the editor's world has
 * shows; the owners' scope and the stance colours need a player's seat, which the editor has not.
 */
export function createMinimapFilters(deps: MinimapFilterDeps): MinimapFilterControl {
  const words = messages().hud.minimap;
  let filters = deps.filters;
  const control = button('on-button editor-minimap__filters', MINIMAP_FILTERS_ICON);
  control.setAttribute('aria-label', words.filters);
  control.setAttribute('aria-haspopup', 'dialog');
  setTip(control, words.filters);
  const list = createPopover(
    deps.frame,
    control,
    'editor-viewbar__list editor-minimap-filters',
    words.filters,
    { host: deps.frame, beside: () => deps.minimap },
  );

  const change = (next: MinimapFilters): void => {
    filters = next;
    show();
    deps.onChange(next);
  };
  const head = element('div', 'editor-minimap-filters__head');
  const title = element('h3', 'editor-minimap-filters__title');
  write(title, words.filters);
  const all = button('on-button editor-minimap-filters__all');
  const allShown = (): boolean => EDITOR_MINIMAP_LAYERS.every((layer) => filters.layers[layer]);
  all.addEventListener('click', () => {
    const shown = !allShown();
    const layers = { ...filters.layers };
    for (const layer of EDITOR_MINIMAP_LAYERS) layers[layer] = shown;
    change({ ...filters, layers });
  });
  head.append(title, all);
  const rows = EDITOR_MINIMAP_LAYERS.map((layer) => {
    const row = button('editor-viewbar__row');
    const sign = element('span', 'editor-minimap-filters__sign', MINIMAP_LAYER_ICONS[layer]);
    sign.setAttribute('aria-hidden', 'true');
    const name = element('span', 'editor-viewbar__name');
    write(name, words.layers[layer]);
    row.append(sign, name);
    setTip(row, words.layerTips[layer]);
    row.addEventListener('click', () =>
      change({ ...filters, layers: { ...filters.layers, [layer]: !filters.layers[layer] } }),
    );
    return row;
  });
  const layerGroup = element('div', 'editor-minimap-filters__layers');
  layerGroup.setAttribute('role', 'group');
  layerGroup.setAttribute('aria-label', words.filters);
  layerGroup.append(...rows);
  const caption = (text: string): HTMLElement => {
    const made = element('h3', 'editor-minimap-filters__title');
    write(made, text);
    return made;
  };
  const ground = choiceRow(
    MINIMAP_GROUND_MODES,
    words.ground,
    words.grounds,
    words.groundTips,
    () => filters.ground,
    (next) => change({ ...filters, ground: next }),
  );
  const markers = choiceRow(
    MINIMAP_MARKER_SIZES,
    words.markerSize,
    words.markerSizes,
    words.markerSizeTips,
    () => filters.markerSize,
    (next) => change({ ...filters, markerSize: next }),
  );
  list.body.append(
    head,
    layerGroup,
    caption(words.ground),
    ground.element,
    caption(words.markerSize),
    markers.element,
  );
  function show(): void {
    for (const [at, layer] of EDITOR_MINIMAP_LAYERS.entries()) {
      const row = rows[at];
      if (row !== undefined) setAttribute(row, 'aria-pressed', String(filters.layers[layer]));
    }
    write(all, allShown() ? words.hideAll : words.showAll);
    ground.show();
    markers.show();
  }
  show();
  return { button: control, list, dispose: () => list.dispose() };
}
