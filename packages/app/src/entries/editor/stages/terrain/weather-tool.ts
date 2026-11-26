import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  commitWeather,
  DENSITY_STEP,
  WEATHER_DENSITY,
  type WeatherArea,
  withoutWeatherArea,
  withWeatherArea,
  withWeatherAreaAt,
} from '@open-northland/editor/terrain';
import type { WeatherKind } from '@open-northland/render/data';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { Tile } from '../../../../view/picking.js';
import { NODE_STEP_X, type NodeRange } from '../../layers/range.js';
import { createWeatherInput } from './weather-input.js';
import type { NodeRect, WeatherOutlineView } from './weather-outline.js';
import { createWeatherPanel, weatherAreaText } from './weather-panel.js';

/** How far from an edge of the selected area, in screen px, the pointer takes it. An editor design
 *  value. */
const EDGE_REACH_PX = 9;

/** What the tool asks of the map view. */
export interface WeatherMap {
  readonly canvas: HTMLCanvasElement;
  nodeAt(clientX: number, clientY: number): Tile | null;
  spaceGrabs(): boolean;
  /** The view's scale. */
  zoom(): number;
  /** Bring the nodes of `box` into view when none of them shows. */
  reveal(box: NodeRange): void;
  /** Draw the map's areas and a drag's frame; null draws none. */
  show(view: WeatherOutlineView | null): void;
}

export interface WeatherToolDeps {
  readonly words: EditorMessages['terrain'];
  readonly model: MapModel;
  readonly history: History;
  readonly map: WeatherMap;
  /** Whether the left button draws areas now: the tool is chosen, its stage open, the map free. */
  readonly draws: () => boolean;
  /** A row the keyboard held left the list: the keyboard goes to the tool's tile. */
  readonly leave: () => void;
}

/** „Obszar pogody” (UI.md "Teren"): its options, the map's areas and the drags that make them. */
export interface WeatherTool {
  readonly panel: HTMLElement;
  /** Whether the areas show: while the tool is chosen on its open stage. */
  setShown(shown: boolean): void;
  /** An undo or redo of a change of the areas ran: the areas it changed come into view. */
  travelled(): void;
  dispose(): void;
}

const rectOf = ({ min, max }: WeatherArea): NodeRect => ({ x0: min.hx, y0: min.hy, x1: max.hx, y1: max.hy });
const rangeOf = ({ x0, y0, x1, y1 }: NodeRect): NodeRange => ({ x0, y0, x1, y1 });
const sameArea = (a: WeatherArea | undefined, b: WeatherArea | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export function createWeatherTool(deps: WeatherToolDeps): WeatherTool {
  const { model, history, map } = deps;
  const words = deps.words.weather;
  const areas = (): readonly WeatherArea[] => model.main.script.start.weather;
  let kind: WeatherKind = 'rain';
  let density: number = WEATHER_DENSITY.initial;
  let selected: number | null = null;
  let shown = false;
  let drag: NodeRect | null = null;
  /** The nodes of the areas the last change of the list changed, which an undo brings into view. */
  let changed: NodeRange | null = null;

  const step = (key: 'weatherAdded' | 'weatherChanged' | 'weatherRemoved') => ({
    key: `terrain.steps.${key}`,
    params: key === 'weatherAdded' ? { kind: words.kinds[kind] } : {},
  });
  const commit = (
    edit: Parameters<typeof commitWeather>[2],
    key: 'weatherAdded' | 'weatherChanged' | 'weatherRemoved',
  ): void => {
    commitWeather(model, history, edit, step(key));
    // What the author just did shows; only an undo or redo brings an area into view.
    changed = null;
  };
  /** The selected area with `patch`, as one step. */
  const changeSelected = (patch: Partial<WeatherArea>): void => {
    const at = selected;
    const area = at === null ? undefined : areas()[at];
    if (at === null || area === undefined) return;
    const next = { ...area, ...patch };
    if (sameArea(next, area)) return;
    commit((script) => withWeatherAreaAt(script, model.main.terrain, at, next), 'weatherChanged');
  };

  const panel = createWeatherPanel(deps.words, {
    kind(next) {
      kind = next;
      changeSelected({ weather: next });
      draw();
    },
    density(value, done) {
      density = value;
      if (done) changeSelected({ density: value * DENSITY_STEP });
      draw();
    },
    select: (index) => select(index, true),
    remove(index) {
      commit((script) => withoutWeatherArea(script, index), 'weatherRemoved');
    },
    leave: deps.leave,
  });

  /** The areas on the map, which a drag redraws alone. */
  const drawMap = (): void => {
    const list = areas();
    map.show(
      shown
        ? {
            areas: list.map((area, index) => ({
              rect: rectOf(area),
              label: weatherAreaText(words, area),
              lit: index === selected,
            })),
            drag,
          }
        : null,
    );
  };
  const draw = (): void => {
    panel.show(areas(), selected, kind, density);
    drawMap();
  };
  /** Select the area at `index`, whose kind and density the options take; `reveal` brings it into view. */
  function select(index: number | null, reveal = false): void {
    const area = index === null ? undefined : areas()[index];
    selected = area === undefined ? null : index;
    if (area !== undefined) {
      kind = area.weather;
      density = Math.round(area.density / DENSITY_STEP);
      if (reveal) map.reveal(rangeOf(rectOf(area)));
    }
    draw();
  }

  let seen = areas();
  const stopListening = model.listen((change) => {
    if (change.kind !== 'document' || change.document !== 'script' || change.subMap !== null) return;
    const now = areas();
    if (now === seen) return;
    let box: NodeRange | null = null;
    for (let index = 0; index < Math.max(now.length, seen.length); index++) {
      const before = seen[index];
      const after = now[index];
      if (sameArea(before, after)) continue;
      for (const area of [before, after]) {
        if (area === undefined) continue;
        const { x0, y0, x1, y1 } = rectOf(area);
        box =
          box === null
            ? { x0, y0, x1, y1 }
            : {
                x0: Math.min(box.x0, x0),
                y0: Math.min(box.y0, y0),
                x1: Math.max(box.x1, x1),
                y1: Math.max(box.y1, y1),
              };
      }
    }
    // A new area at the end is the one the author made, and is the one selected.
    if (now.length === seen.length + 1 && now.slice(0, seen.length).every((area, at) => area === seen[at]))
      selected = now.length - 1;
    seen = now;
    changed = box;
    if (selected !== null && selected >= now.length) selected = null;
    select(selected);
  });

  const input = createWeatherInput({
    canvas: map.canvas,
    nodeAt: (x, y) => map.nodeAt(x, y),
    spaceGrabs: () => map.spaceGrabs(),
    draws: deps.draws,
    areas: () => areas().map(rectOf),
    selected: () => selected,
    edgeReach: () => Math.max(1, Math.round(EDGE_REACH_PX / (NODE_STEP_X * map.zoom()))),
    select: (index) => select(index),
    made(rect, index) {
      const corners = { min: { hx: rect.x0, hy: rect.y0 }, max: { hx: rect.x1, hy: rect.y1 } };
      if (index === null) {
        const area: WeatherArea = { weather: kind, ...corners, density: density * DENSITY_STEP };
        commit((script) => withWeatherArea(script, model.main.terrain, area), 'weatherAdded');
      } else {
        selected = index;
        changeSelected(corners);
      }
    },
    dragging(rect) {
      drag = rect;
      drawMap();
    },
  });

  draw();
  return {
    panel: panel.element,
    setShown(next) {
      if (next === shown) return;
      shown = next;
      if (!next) input.end();
      drawMap();
    },
    travelled() {
      const box = changed;
      changed = null;
      if (box !== null) map.reveal(box);
    },
    dispose() {
      stopListening();
      input.dispose();
      map.show(null);
    },
  };
}
