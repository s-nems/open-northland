import { MAP_WEATHER_DENSITY_FULL, type ScriptMusic, type UiControl } from '@open-northland/data';
import type { SimEvent } from '../../core/events.js';
import type { Entity, World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';
import type { HalfCellNode } from '../../nav/halfcell.js';

export interface GroundMissionMarker {
  readonly style: 'area' | 'magic' | 'import';
  readonly point: HalfCellNode;
}
export interface MissionWeatherRegion {
  readonly weather: 'rain' | 'snow' | 'sand';
  readonly min: HalfCellNode;
  readonly max: HalfCellNode;
  readonly density: number;
}
/** What a script highlights: a control of the interface, the construction window's entry of a building
 *  type, or the humans of a mission group as they stood when the line ran. */
export type HighlightTarget =
  | { readonly kind: 'control'; readonly control: UiControl }
  | { readonly kind: 'building'; readonly houseType: number }
  | { readonly kind: 'people'; readonly humanId: number; readonly entities: readonly Entity[] };
export interface ScriptHighlight {
  /** The seat it shows to; null for every seat. */
  readonly seat: number | null;
  readonly target: HighlightTarget;
  /** The map string its bubble shows; absent for none. */
  readonly text?: number;
}
/** The music a script chose for one seat, or for every seat that has no choice of its own. */
export interface ScriptMusicChoice {
  /** The seat that hears it; null for every seat. */
  readonly seat: number | null;
  readonly music: ScriptMusic;
}
export interface MissionPresentationView {
  readonly guiMarkers: readonly { readonly marker: number; readonly point: HalfCellNode }[];
  readonly groundMarkers: readonly GroundMissionMarker[];
  readonly weather: readonly MissionWeatherRegion[];
  /** In the order they were set. */
  readonly highlights: readonly ScriptHighlight[];
  /** At most one choice for every seat and one per seat. */
  readonly music: readonly ScriptMusicChoice[];
  /** How far the world's light has fallen toward a full night, in percent; 0 is the map's own light. */
  readonly darknessPct: number;
}

const presentation = defineWorldSingleton<{
  gui: Map<number, HalfCellNode>;
  ground: Map<string, GroundMissionMarker>;
  weather: MissionWeatherRegion[];
  highlights: ScriptHighlight[];
  music: ScriptMusicChoice[];
  darknessPct: number;
}>('MissionPresentation', 'players', () => ({
  gui: new Map(),
  ground: new Map(),
  weather: [],
  highlights: [],
  music: [],
  darknessPct: 0,
}));

export const MissionPresentation = presentation.component;

type PersistentEvent = Extract<
  SimEvent,
  {
    kind:
      | 'missionGuiMarker'
      | 'missionAreaMarkers'
      | 'missionImportMarker'
      | 'missionWeather'
      | 'missionHighlight'
      | 'missionHighlightsCleared'
      | 'missionMusic'
      | 'missionDarkness';
  }
>;

const pointKey = (point: HalfCellNode): string => `${point.hx},${point.hy}`;

function sameHighlightTarget(a: HighlightTarget, b: HighlightTarget): boolean {
  switch (a.kind) {
    case 'control':
      return b.kind === 'control' && a.control === b.control;
    case 'building':
      return b.kind === 'building' && a.houseType === b.houseType;
    case 'people':
      return b.kind === 'people' && a.humanId === b.humanId;
  }
}

function copyTarget(target: HighlightTarget): HighlightTarget {
  switch (target.kind) {
    case 'control':
      return { kind: 'control', control: target.control };
    case 'building':
      return { kind: 'building', houseType: target.houseType };
    case 'people':
      return { kind: 'people', humanId: target.humanId, entities: [...target.entities] };
  }
}

export function retainMissionPresentation(world: World, event: PersistentEvent): void {
  presentation.write(world, (state) => {
    switch (event.kind) {
      case 'missionGuiMarker':
        if (event.placed) state.gui.set(event.marker, { ...event.point });
        else state.gui.delete(event.marker);
        break;
      case 'missionImportMarker':
        if (event.placed)
          state.ground.set(pointKey(event.point), { style: 'import', point: { ...event.point } });
        else state.ground.delete(pointKey(event.point));
        break;
      case 'missionAreaMarkers':
        for (const point of event.points) {
          if (event.placed) {
            state.ground.set(pointKey(point), { style: event.magic ? 'magic' : 'area', point: { ...point } });
          } else state.ground.delete(pointKey(point));
        }
        break;
      case 'missionHighlight':
        // Set again for the same seat, a highlight takes the new text and moves to the end.
        state.highlights = state.highlights.filter(
          (each) => each.seat !== event.seat || !sameHighlightTarget(each.target, event.target),
        );
        state.highlights.push({
          seat: event.seat,
          target: copyTarget(event.target),
          ...(event.text === null ? {} : { text: event.text }),
        });
        break;
      case 'missionHighlightsCleared':
        state.highlights =
          event.seat === null ? [] : state.highlights.filter((each) => each.seat !== event.seat);
        break;
      case 'missionMusic':
        // A choice for every seat takes each seat's own away.
        state.music = event.seat === null ? [] : state.music.filter((each) => each.seat !== event.seat);
        state.music.push({ seat: event.seat, music: { ...event.music } });
        break;
      case 'missionDarkness':
        state.darknessPct = event.darknessPct;
        break;
      case 'missionWeather': {
        // A repeated extent moves to the end: overlap follows write order, including zero-density clears.
        state.weather = state.weather.filter(
          (region) =>
            region.weather !== event.weather ||
            region.min.hx !== event.min.hx ||
            region.min.hy !== event.min.hy ||
            region.max.hx !== event.max.hx ||
            region.max.hy !== event.max.hy,
        );
        state.weather.push({
          weather: event.weather,
          min: { ...event.min },
          max: { ...event.max },
          density: event.density,
        });
        break;
      }
    }
  });
}

/**
 * Lays a map's `[misc_weather]` rectangles down in file order, as the original does at map load. Call
 * it while building the world, before any script write, so a later `SetWeather` over the same extent
 * wins. Densities clamp to the original's scale; an empty list leaves the world untouched.
 */
export function seedMapWeather(world: World, regions: readonly MissionWeatherRegion[]): void {
  for (const { weather, min, max, density } of regions) {
    retainMissionPresentation(world, {
      kind: 'missionWeather',
      weather,
      min,
      max,
      density: Math.min(MAP_WEATHER_DENSITY_FULL, Math.max(0, density)),
    });
  }
}

export function missionPresentation(world: World): MissionPresentationView {
  const state = presentation.read(world);
  return {
    guiMarkers: [...state.gui].map(([marker, point]) => ({ marker, point: { ...point } })),
    groundMarkers: [...state.ground.values()].map(({ style, point }) => ({ style, point: { ...point } })),
    weather: state.weather.map(({ weather, min, max, density }) => ({
      weather,
      min: { ...min },
      max: { ...max },
      density,
    })),
    highlights: state.highlights.map(({ seat, target, text }) => ({
      seat,
      target: copyTarget(target),
      ...(text === undefined ? {} : { text }),
    })),
    music: state.music.map(({ seat, music }) => ({ seat, music: { ...music } })),
    darknessPct: state.darknessPct,
  };
}
