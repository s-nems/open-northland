import { DENSITY_STEP, WEATHER_DENSITY, type WeatherArea } from '@open-northland/editor/terrain';
import { WEATHER_KINDS, type WeatherKind } from '@open-northland/render/data';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, formatNumber } from '../../../../i18n/index.js';
import { createSlider } from '../../../controls/slider.js';
import { showOnMapButton } from '../../../shell/map/show-on-map.js';
import { noteLine } from '../../../shell/note.js';
import { walkStripWithArrows } from '../../../shell/strip-keys.js';

const DELETE_KEY = 'Delete';
/** The fraction digits a stored density keeps on screen, as „Natężenie” counts it. */
const DENSITY_DIGITS = 2;

/** A stored density as „Natężenie” counts it, with the fraction an imported one may hold. */
function densityText(stored: number): string {
  return formatNumber(stored / DENSITY_STEP, DENSITY_DIGITS);
}

/** An area as its frame on the map names it: its kind and its density as „Natężenie” counts it. */
export function weatherAreaLabel(words: EditorMessages['terrain']['weather'], area: WeatherArea): string {
  return formatMessage(words.label, { kind: words.kinds[area.kind], density: densityText(area.density) });
}

/** An area as its row names it: its kind, its density as „Natężenie” counts it and its corners. */
export function weatherAreaText(words: EditorMessages['terrain']['weather'], area: WeatherArea): string {
  return formatMessage(words.area, {
    kind: words.kinds[area.kind],
    density: densityText(area.density),
    x0: area.min.hx,
    y0: area.min.hy,
    x1: area.max.hx,
    y1: area.max.hy,
  });
}

export interface WeatherPanelEvents {
  readonly kind: (kind: WeatherKind) => void;
  /** „Natężenie” moved; `done` once the author let it go. */
  readonly density: (value: number, done: boolean) => void;
  readonly select: (index: number) => void;
  /** „Pokaż na mapie” of area `index`, which leaves the selection as it is. */
  readonly show: (index: number) => void;
  readonly remove: (index: number) => void;
  /** A row the keyboard held left the list: the keyboard goes where the stage says. */
  readonly leave: () => void;
}

export interface WeatherPanel {
  readonly element: HTMLElement;
  /** The map's areas, `selected` lit, and the kind and stored density the controls show: the selected
   *  area's, or the next new area's. */
  show(areas: readonly WeatherArea[], selected: number | null, kind: WeatherKind, density: number): void;
}

/**
 * The options of „Obszar pogody”: the kind and „Natężenie” of the next area, or of the
 * one selected, what a drag does now, and the map's areas, each a row that selects it with „Usuń”.
 */
export function createWeatherPanel(
  words: EditorMessages['terrain'],
  shell: EditorMessages['shell'],
  events: WeatherPanelEvents,
): WeatherPanel {
  const own = words.weather;
  const root = element('div', 'editor-terrain__section editor-weather');
  const kind = createSegmented(WEATHER_KINDS, own.kind, (next) => events.kind(next));
  const syncKindKeys = walkStripWithArrows(kind.element);
  const kindRow = element('div', 'editor-terrain__row editor-terrain__row--wide');
  const kindCaption = element('span', '');
  write(kindCaption, own.kind);
  kindRow.append(kindCaption, kind.element);
  const densityTip = formatMessage(own.densityTip, { min: WEATHER_DENSITY.least, max: WEATHER_DENSITY.most });
  const density = createSlider(
    own.density,
    densityTip,
    { ...WEATHER_DENSITY, step: 1 },
    (value) => events.density(value, false),
    (value) => events.density(value, true),
  );
  const state = element('p', 'editor-note');
  const listTitle = element('h4', 'editor-terrain__label');
  write(listTitle, own.list);
  const list = element('ul', 'editor-weather__list');
  const note = noteLine(own.note);
  root.append(kindRow, density.element, state, listTitle, list, note);
  const kinds = {
    rain: { label: own.kinds.rain },
    snow: { label: own.kinds.snow },
    sand: { label: own.kinds.sand },
  };

  return {
    element: root,
    show(areas, selected, chosen, value) {
      kind.update(kinds, chosen);
      syncKindKeys();
      density.show(Math.round(value / DENSITY_STEP), densityText(value));
      write(state, selected === null ? own.idle : own.selected);
      // A row under the keyboard keeps it, or hands it to its neighbour when it left.
      const held = document.activeElement;
      const heldRow = held instanceof HTMLElement && list.contains(held) ? held.closest('li') : null;
      const heldAt = heldRow === null ? -1 : [...list.children].indexOf(heldRow);
      const heldRemove = held instanceof HTMLElement && held.dataset.remove !== undefined;
      const rows = areas.map((area, index) => {
        const row = element('li', 'editor-weather__row');
        const text = weatherAreaText(own, area);
        const pick = button('editor-weather__area');
        write(pick, text);
        setAttribute(pick, 'aria-pressed', String(index === selected));
        pick.addEventListener('click', () => events.select(index));
        // Delete on a row removes its area, as its „Usuń” does.
        row.addEventListener('keydown', (event) => {
          if (event.key !== DELETE_KEY) return;
          event.preventDefault();
          events.remove(index);
        });
        const remove = button('on-button');
        remove.dataset.remove = '';
        write(remove, own.remove);
        const label = formatMessage(own.removeLabel, { area: text });
        remove.setAttribute('aria-label', label);
        setTip(remove, label);
        remove.addEventListener('click', () => events.remove(index));
        row.append(
          pick,
          showOnMapButton(shell, () => events.show(index), text),
          remove,
        );
        return row;
      });
      if (rows.length === 0) {
        const empty = element('li', 'editor-note');
        write(empty, own.none);
        rows.push(empty);
      }
      list.replaceChildren(...rows);
      if (heldAt < 0) return;
      const row = areas.length === 0 ? null : list.children[Math.min(heldAt, areas.length - 1)];
      const target = row?.querySelector<HTMLButtonElement>(
        heldRemove ? '[data-remove]' : '.editor-weather__area',
      );
      if (target === null || target === undefined) events.leave();
      else target.focus({ preventScroll: true });
    },
  };
}
