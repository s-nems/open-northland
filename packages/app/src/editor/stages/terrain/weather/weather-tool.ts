import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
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
import type { Tile } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { joinedRange, NODE_STEP_X, type NodeRange } from '../../../layers/range.js';
import type { ShowPlace } from '../../../shell/map/show-on-map.js';
import type { NodeRect, WeatherOutlineView } from '../weather-outline.js';
import { createWeatherInput } from './weather-input.js';
import { createWeatherPanel, weatherAreaLabel } from './weather-panel.js';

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
  /** Move the view to `place` and ring it, as „Pokaż na mapie” does. */
  readonly showPlace: ShowPlace;
  /** Draw the map's areas and a drag's frame; null draws none. */
  show(view: WeatherOutlineView | null): void;
}

export interface WeatherToolDeps {
  readonly words: EditorMessages['terrain'];
  readonly shell: EditorMessages['shell'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly map: WeatherMap;
  /** Whether the left button draws areas now: the tool is chosen, its stage open, the map free. */
  readonly draws: () => boolean;
  /** A row the keyboard held left the list: the keyboard goes to the tool's tile. */
  readonly leave: () => void;
  /** Say a passing note by the status bar. */
  readonly say: (text: string) => void;
  /** Take back the passing note: the author did something the tool accepted. */
  readonly quiet: () => void;
}

/** „Obszar pogody”: its options, the map's areas and the drags that make them. */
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
  const { model, scope, history, map } = deps;
  const words = deps.words.weather;
  const areas = (): readonly WeatherArea[] => scope.script.start.weather;
  /** The kind and stored density the next new area takes; selecting an area leaves them. */
  let next: { kind: WeatherKind; density: number } = {
    kind: 'rain',
    density: WEATHER_DENSITY.initial * DENSITY_STEP,
  };
  /** The selected area, followed by its object through a change of the list. */
  let selected: number | null = null;
  let shown = false;
  let drag: NodeRect | null = null;
  /** The nodes of the areas the last change of the list changed, which an undo brings into view. */
  let changed: NodeRange | null = null;

  const step = (key: 'weatherAdded' | 'weatherChanged' | 'weatherRemoved') => ({
    key: `terrain.steps.${key}`,
    params: key === 'weatherAdded' ? { kind: words.kinds[next.kind] } : {},
  });
  const commit = (
    edit: Parameters<typeof commitWeather>[3],
    key: 'weatherAdded' | 'weatherChanged' | 'weatherRemoved',
  ): void => {
    commitWeather(model, history, scope.subMap, edit, step(key));
    // What the author just did shows; only an undo or redo brings an area into view.
    changed = null;
    deps.quiet();
  };
  const selectedArea = (): WeatherArea | undefined => (selected === null ? undefined : areas()[selected]);
  /** The selected area with `patch`, as one step. */
  const changeSelected = (patch: Partial<WeatherArea>): void => {
    const at = selected;
    const area = selectedArea();
    if (at === null || area === undefined) return;
    const changedArea = { ...area, ...patch };
    if (sameArea(changedArea, area)) return;
    commit((script) => withWeatherAreaAt(script, scope.terrain, at, changedArea), 'weatherChanged');
  };

  // The controls edit the selected area, and with none the next one.
  const panel = createWeatherPanel(deps.words, deps.shell, {
    kind(kind) {
      if (selectedArea() === undefined) next = { ...next, kind };
      else changeSelected({ kind });
      draw();
    },
    density(value, done) {
      if (selectedArea() === undefined) next = { ...next, density: value * DENSITY_STEP };
      else if (done) changeSelected({ density: value * DENSITY_STEP });
      if (selectedArea() === undefined || done) draw();
    },
    select: (index) => select(index, true),
    show(index) {
      const area = areas()[index];
      if (area !== undefined) map.showPlace({ kind: 'nodes', box: rangeOf(rectOf(area)) });
    },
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
              label: weatherAreaLabel(words, area),
              lit: index === selected,
            })),
            drag,
          }
        : null,
    );
  };
  const draw = (): void => {
    const area = selectedArea();
    panel.show(areas(), selected, area?.kind ?? next.kind, area?.density ?? next.density);
    drawMap();
  };
  /** Select the area at `index`; `reveal` brings it into view. */
  function select(index: number | null, reveal = false): void {
    const area = index === null ? undefined : areas()[index];
    selected = area === undefined ? null : index;
    deps.quiet();
    if (area !== undefined && reveal) map.reveal(rangeOf(rectOf(area)));
    draw();
  }

  let seen = areas();
  const stopListening = model.listen((change) => {
    if (change.kind !== 'document' || change.document !== 'script' || change.subMap !== scope.subMap) return;
    const now = areas();
    if (now === seen) return;
    // A drag made on the list before it changed would land on another area.
    input.cancel();
    changed = changedBox(seen, now);
    const before = selected === null ? undefined : seen[selected];
    if (now.length === seen.length + 1 && now.slice(0, seen.length).every((area, at) => area === seen[at]))
      // A new area at the end is the one the author made, and is the one selected.
      selected = now.length - 1;
    else if (before !== undefined) {
      const found = now.indexOf(before);
      // The selected area stays selected where it moved to, and where it changed in place.
      selected = found >= 0 ? found : now.length === seen.length ? selected : null;
    }
    seen = now;
    draw();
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
        const area: WeatherArea = { kind: next.kind, ...corners, density: next.density };
        commit((script) => withWeatherArea(script, scope.terrain, area), 'weatherAdded');
      } else {
        selected = index;
        changeSelected(corners);
      }
    },
    dragging(rect) {
      drag = rect;
      drawMap();
    },
    cancelled: () => deps.say(words.dragCancelled),
  });

  draw();
  return {
    panel: panel.element,
    setShown(nextShown) {
      if (nextShown === shown) return;
      shown = nextShown;
      if (!nextShown) input.end();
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

/** The nodes of the areas that differ between two lists, by place; null when none does. */
function changedBox(before: readonly WeatherArea[], after: readonly WeatherArea[]): NodeRange | null {
  let box: NodeRange | null = null;
  for (let index = 0; index < Math.max(before.length, after.length); index++) {
    if (sameArea(before[index], after[index])) continue;
    for (const area of [before[index], after[index]]) {
      if (area !== undefined) box = joinedRange(box, rangeOf(rectOf(area)));
    }
  }
  return box;
}
