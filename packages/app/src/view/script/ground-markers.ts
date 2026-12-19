import type { LoadedMapObjects, MapObjectsData } from '@open-northland/content/object-gfx/objects';
import { diag } from '@open-northland/platform/log';
import type { MapObjectSprite } from '@open-northland/render';
import type { HalfCellNode, MissionPresentationView, SimEvent } from '@open-northland/sim';

/**
 * The markers a map script stands on the ground: the area rings, their magic and fire variants and the
 * import markers. Original behavior: each is a map object drawn with landscape art, sorted among the
 * people and houses. Here each joins the world's standing map objects, which sort by their point and
 * hide on unexplored ground.
 */

type GroundMarkerStyle = MissionPresentationView['groundMarkers'][number]['style'];

/** The landscape records each style draws at its point, bottom first: the original's, but for the fire
 *  ring of our own. The import marker's record is spelled `fx Marker` in the data. */
const MARKER_LANDSCAPES: Readonly<Record<GroundMarkerStyle, readonly string[]>> = {
  area: ['player01 work extern 01'],
  magic: ['fx fire incense', 'fx fire small', 'fx star', 'fx fog waterfall'],
  fire: ['fx fire'],
  import: ['fx Marker'],
};
/** How far (world px) the import marker hangs above its point; its depth stays at the point. */
const IMPORT_MARKER_RAISE = 60;

interface GroundMarkerSurface {
  addMapObjects(sprites: readonly MapObjectSprite[]): void;
  removeMapObject(sprite: MapObjectSprite): void;
}

export type LoadMarkerObjects = (objects: MapObjectsData) => Promise<LoadedMapObjects>;

export interface GroundMarkers {
  /** Apply a ground marker event; every other event is ignored. */
  apply(event: SimEvent): void;
  /** Place the markers a save kept, one load per style. */
  restore(markers: MissionPresentationView['groundMarkers']): void;
  /** Stops placing art that is still loading. */
  dispose(): void;
}

/** One marker per point, as the sim keeps them; its sprites stay empty until the art has loaded. */
interface PlacedMarker {
  readonly style: GroundMarkerStyle;
  sprites: readonly MapObjectSprite[];
}

const pointKey = (p: HalfCellNode): string => `${p.hx},${p.hy}`;

export function createGroundMarkers(surface: GroundMarkerSurface, load: LoadMarkerObjects): GroundMarkers {
  const placed = new Map<string, PlacedMarker>();
  let disposed = false;

  const take = (key: string): void => {
    const marker = placed.get(key);
    if (marker === undefined) return;
    placed.delete(key);
    for (const sprite of marker.sprites) surface.removeMapObject(sprite);
  };

  const place = (style: GroundMarkerStyle, points: readonly HalfCellNode[]): void => {
    const fresh: { readonly key: string; readonly marker: PlacedMarker; readonly point: HalfCellNode }[] = [];
    for (const point of points) {
      const key = pointKey(point);
      if (placed.get(key)?.style === style) continue;
      take(key);
      const marker: PlacedMarker = { style, sprites: [] };
      placed.set(key, marker);
      fresh.push({ key, marker, point });
    }
    if (fresh.length === 0) return;
    const types = MARKER_LANDSCAPES[style];
    const placements: number[] = [];
    for (const { point } of fresh) {
      for (let type = 0; type < types.length; type++) placements.push(point.hx, point.hy, type);
    }
    load({ types, placements })
      .then(({ byPlacement }) => {
        if (disposed) return;
        const added: MapObjectSprite[] = [];
        fresh.forEach(({ key, marker }, index) => {
          // Taken away or restyled while its art loaded.
          if (placed.get(key) !== marker) return;
          const sprites: MapObjectSprite[] = [];
          for (let type = 0; type < types.length; type++) {
            const sprite = byPlacement.get(index * types.length + type);
            if (sprite === undefined) continue;
            // The records stand on no ground of their own, which would make them flat decor under
            // every entity; a marker stands among them instead.
            const lift = (sprite.lift ?? 0) + (style === 'import' ? IMPORT_MARKER_RAISE : 0);
            sprites.push({ ...sprite, decor: false, ...(lift !== 0 ? { lift } : {}) });
          }
          marker.sprites = sprites;
          added.push(...sprites);
        });
        if (added.length > 0) surface.addMapObjects(added);
      })
      .catch((error: unknown) => diag.warn('missions', `ground marker art failed to load: ${String(error)}`));
  };

  return {
    apply(event) {
      switch (event.kind) {
        case 'missionAreaMarkers':
          if (event.placed) place(event.style, event.points);
          else for (const point of event.points) take(pointKey(point));
          return;
        case 'missionImportMarker':
          if (event.placed) place('import', [event.point]);
          else take(pointKey(event.point));
          return;
        default:
          return;
      }
    },
    restore(markers) {
      const byStyle = new Map<GroundMarkerStyle, HalfCellNode[]>();
      for (const { style, point } of markers) {
        const points = byStyle.get(style) ?? [];
        points.push(point);
        byStyle.set(style, points);
      }
      for (const [style, points] of byStyle) place(style, points);
    },
    // The surface goes with the view, so the placed sprites are left to it.
    dispose() {
      disposed = true;
    },
  };
}
