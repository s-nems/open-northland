import { diag } from '@open-northland/platform/log';
import {
  cellColourResolver,
  flatTileColour,
  type MinimapFeature,
  type SceneTerrain,
} from '@open-northland/render';
import type { MinimapGroundMode } from '@open-northland/render/data';
import type { FogView, WorldSnapshot } from '@open-northland/sim';
import type { Rect } from '@open-northland/ui/layout/geometry';
import {
  createCachedMinimapBake,
  type MinimapBakeObjects,
  type MinimapBaker,
  type MinimapBakerFactory,
  type MinimapGroundPicture,
  minimapBakeScene,
  pictureBands,
  RGBA,
} from '@open-northland/world-view/minimap/bake';
import { createSeenStandingObjects } from '@open-northland/world-view/minimap/live-objects';
import { BufferImageSource, type Container, Sprite, Texture } from 'pixi.js';

/** The least wall time between two looks for a change of the seen forest and ore, in ms. */
export const OBJECT_REBAKE_INTERVAL_MS = 4000;
/** The widest bake in raster widths per display px; a map shown wider upscales it. Measured on
 *  magiczny_las at DPR 2: the capped 2640x1172 bake takes about 930 ms on the worker. */
export const MAX_BAKE_ZOOM = 2;
/** Wall ms a new bake size must hold before it bakes, so a wheel-zoom burst asks for one bake. */
export const BAKE_SIZE_SETTLE_MS = 250;

export interface MinimapSurfaceDeps {
  readonly container: Container;
  readonly terrain: SceneTerrain;
  readonly cellColours?: Uint32Array | undefined;
  readonly colourOf?: ((typeId: number) => number | undefined) | undefined;
  /** The feature a standing node of each sim good type draws as; a good absent here draws nothing. */
  readonly featureOfGoodType: ReadonlyMap<number, MinimapFeature>;
  /** Whole-map raster space; the owner transforms and clips all map layers together. */
  readonly map: Rect;
  /** Display px per screen px. */
  readonly resolution: () => number;
  /** The whole map's drawn width in screen px, its own zoom included. */
  readonly shownWidth: () => number;
  readonly baker: MinimapBakerFactory;
  /** The ground mode chosen in the filters. */
  readonly groundMode: () => MinimapGroundMode;
  /** Wall-clock ms. */
  readonly now: () => number;
}

export interface MinimapSurface {
  /** Rebake when the ground mode changed, at once and at the baked size; when the bake size, the shown
   *  width in display px up to {@link MAX_BAKE_ZOOM} raster widths, settled on a new value; or when the
   *  forest and ore the viewer sees through `fog` changed, looked for at most once per
   *  {@link OBJECT_REBAKE_INTERVAL_MS}. A bake runs on the baker, one at a time; the shown
   *  picture stays until the next lands on a later sync. A failed bake bakes once on the calling thread
   *  and stops rebaking. */
  sync(snapshot: WorldSnapshot, fog: FogView | null): void;
  dispose(): void;
}

export function createMinimapSurface(deps: MinimapSurfaceDeps): MinimapSurface {
  const { terrain, cellColours, colourOf, featureOfGoodType, map, resolution, shownWidth } = deps;
  const colours = cellColourResolver(cellColours, (id) => colourOf?.(id) ?? flatTileColour(id));
  const scene = minimapBakeScene(terrain, colours);
  const baker: MinimapBaker = deps.baker(scene);
  let texture: Texture | null = null;
  /** The texture source the GPU holds and the pixels it shows, so a picture of rows lands in them. */
  let shown: { readonly source: BufferImageSource; pixels: Uint8Array } | null = null;
  const ground = new Sprite();
  ground.visible = false;
  ground.position.set(map.x, map.y);
  deps.container.addChild(ground);
  let bakedWidth = 0;
  let bakedMode: MinimapGroundMode | null = null;
  let wantedWidth = 0;
  let wantedSince = Number.NEGATIVE_INFINITY;
  const seenObjects = createSeenStandingObjects(featureOfGoodType);
  let objectsCheckedAt = Number.NEGATIVE_INFINITY;
  /** Whether the baker holds the seen objects, so later bakes hand it their changes alone. */
  let objectsSent = false;
  let baking = false;
  /** After the baker failed: shows the calling thread's one bake graded for a mode. */
  let showFallback: ((mode: MinimapGroundMode) => void) | null = null;
  let disposed = false;

  /** A bake of the shown size goes into the texture the GPU holds, a picture of rows into those rows;
   *  another size takes a new texture. */
  const show = ({ rgba, rows }: MinimapGroundPicture, width: number, height: number): void => {
    if (shown !== null && shown.source.width === width && shown.source.height === height) {
      if (rows === undefined) {
        shown.pixels = rgba;
        shown.source.resource = rgba;
        shown.source.update();
        return;
      }
      for (const band of pictureBands({ rgba, rows }, width)) {
        shown.pixels.set(band.rgba, band.start * width * RGBA);
        shown.source.update(band.start * width, band.end * width);
      }
      return;
    }
    const source = new BufferImageSource({ resource: rgba, width, height, scaleMode: 'linear' });
    shown = { source, pixels: rgba };
    const next = new Texture({ source });
    ground.texture = next;
    ground.width = map.w;
    ground.height = map.h;
    ground.visible = true;
    texture?.destroy(true);
    texture = next;
  };

  return {
    sync: (snapshot, fog) => {
      const width = Math.max(1, Math.round(Math.min(shownWidth(), map.w * MAX_BAKE_ZOOM) * resolution()));
      const now = deps.now();
      if (width !== wantedWidth) {
        wantedWidth = width;
        wantedSince = now;
      }
      if (baking || disposed) return;
      const mode = deps.groundMode();
      const modeDue = mode !== bakedMode;
      if (showFallback !== null) {
        if (modeDue) showFallback(mode);
        return;
      }
      // The first bake goes at once; a later size waits for the shown width or resolution to settle.
      const sizeDue = width !== bakedWidth && (bakedWidth === 0 || now - wantedSince >= BAKE_SIZE_SETTLE_MS);
      let objectsDue = false;
      if (now - objectsCheckedAt >= OBJECT_REBAKE_INTERVAL_MS && seenObjects.stale(snapshot, fog)) {
        objectsCheckedAt = now;
        objectsDue = seenObjects.refresh(snapshot, fog);
      }
      if (!sizeDue && !objectsDue && !modeDue) return;
      // A mode flip alone keeps the baked size, which the baker can grade again without rasterizing.
      const bakeWidth = sizeDue ? width : bakedWidth;
      const height = Math.max(1, Math.round((bakeWidth * map.h) / map.w));
      let objects: MinimapBakeObjects = {};
      if (objectsDue)
        objects = objectsSent ? { changes: seenObjects.changes() } : { objects: seenObjects.objects() };
      objectsSent ||= objectsDue;
      baking = true;
      baker.bake(bakeWidth, height, mode, objects).then(
        (picture) => {
          baking = false;
          if (disposed) return;
          bakedWidth = bakeWidth;
          bakedMode = mode;
          show(picture, bakeWidth, height);
        },
        (err: unknown) => {
          baking = false;
          if (disposed) return;
          // One bake on this thread keeps the ground; the picture then holds still but for its mode.
          diag.warn('hud', `minimap ground bake failed, baking once inline: ${String(err)}`);
          const inline = createCachedMinimapBake(scene).bake;
          show(inline(bakeWidth, height, mode, { objects: seenObjects.objects() }), bakeWidth, height);
          bakedMode = mode;
          showFallback = (next) => {
            show(inline(bakeWidth, height, next), bakeWidth, height);
            bakedMode = next;
          };
        },
      );
    },
    dispose: () => {
      disposed = true;
      baker.dispose();
      ground.destroy();
      texture?.destroy(true);
    },
  };
}
