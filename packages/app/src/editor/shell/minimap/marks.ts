import type { NodeBox } from '@open-northland/data';
import { IN_SET } from '@open-northland/editor/model';
import type { WorldBounds } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import type { SpeciesRows } from '../../../game/snapshot/index.js';
import { element } from '../../../hud/dom/parts/dom.js';
import { MinimapDotPlot } from '../../../hud/minimap/dots.js';
import type { MinimapFilters } from '../../../hud/minimap/filters.js';
import { createRoadRaster } from '../../../hud/minimap/road-layer.js';
import { type DotRaster, MARKER_SIZE_SCALES, stampMark } from '../../../hud/minimap/stamps.js';

/** What the marks read of the content and the script: a trade's role and a player's colour slot. */
export interface MinimapRoles {
  readonly isFighterJob: (jobType: number) => boolean;
  readonly isHeroJob: (jobType: number) => boolean;
  /** The content's monster species, whose played job marks a monster as its trade would. */
  readonly species: SpeciesRows['species'];
  /** The colour slot a player wears, as the game's minimap colours its markers. */
  readonly playerSlot: (player: number) => number;
}

export interface MinimapMarksDeps {
  readonly bounds: WorldBounds;
  /** The road lane the model edits, one entry per half-cell node; `IN_SET` lays a road. */
  readonly roads: Uint8Array;
  /** The map's width in half-cell nodes. */
  readonly nodeWidth: number;
  readonly roles: MinimapRoles;
  readonly filters: MinimapFilters;
}

/**
 * What the editor's minimap marks over its ground, as the game's minimap marks a world without fog: the
 * laid roads, then the world's buildings, people, animals, vehicles, signposts and chests through the
 * game's own plot. Each is a canvas over the ground, stamped only when its source, the filters or the
 * size change, never per frame.
 */
export interface MinimapMarks {
  /** The roads' canvas, then the markers' over it. */
  readonly canvases: readonly HTMLCanvasElement[];
  /** The canvases are `pxW` x `pxH` device px, `pxPerMinimapPx` of them to a design px of the panel. */
  resize(pxW: number, pxH: number, pxPerMinimapPx: number): void;
  /** The world the view shows now; null marks none of it. */
  showWorld(snapshot: WorldSnapshot | null): void;
  /** The road lane changed in `box`. */
  roadsChanged(box: NodeBox): void;
  setFilters(filters: MinimapFilters): void;
}

/** A canvas with a raster the size of its pixels. */
interface MarkCanvas {
  readonly canvas: HTMLCanvasElement;
  image: ImageData | null;
  raster: DotRaster | null;
}

function markCanvas(className: string): MarkCanvas {
  const canvas = element('canvas', className);
  canvas.setAttribute('aria-hidden', 'true');
  return { canvas, image: null, raster: null };
}

function resizeMarks(marks: MarkCanvas, pxW: number, pxH: number): void {
  marks.canvas.width = pxW;
  marks.canvas.height = pxH;
  const image = marks.canvas.getContext('2d')?.createImageData(pxW, pxH) ?? null;
  marks.image = image;
  marks.raster = image === null ? null : { rgba: new Uint8Array(image.data.buffer), width: pxW, height: pxH };
}

function showRaster(marks: MarkCanvas): void {
  if (marks.image !== null) marks.canvas.getContext('2d')?.putImageData(marks.image, 0, 0);
}

export function createMinimapMarks(deps: MinimapMarksDeps): MinimapMarks {
  const { bounds, roads, nodeWidth, roles } = deps;
  const roadMarks = markCanvas('editor-minimap__roads');
  const dotMarks = markCanvas('editor-minimap__marks');
  let filters = deps.filters;
  let world: WorldSnapshot | null = null;
  let pxPerMinimapPx = 1;
  const plot = new MinimapDotPlot();

  // The laid nodes, kept per change of the lane so a redraw never walks the whole lattice.
  const laid = new Set<number>();
  for (let node = 0; node < roads.length; node++) if (roads[node] === IN_SET) laid.add(node);
  const network = { revision: 0, nodes: laid };
  let roadRaster: ReturnType<typeof createRoadRaster> | null = null;
  let roadsDue = false;

  /** Off, the roads' canvas hides as it stands, and catches up with the lane once shown again. */
  const drawRoads = (): void => {
    roadsDue = false;
    roadMarks.canvas.hidden = !filters.layers.roads;
    if (filters.layers.roads && roadRaster?.(network, null, pxPerMinimapPx) === true) showRaster(roadMarks);
  };
  const drawDots = (): void => {
    const raster = dotMarks.raster;
    if (raster === null) return;
    raster.rgba.fill(0);
    if (world !== null) {
      plot.start({
        fog: null,
        bounds,
        scale: raster.width / bounds.width,
        filters,
        isFighterJob: roles.isFighterJob,
        isHeroJob: roles.isHeroJob,
        species: roles.species,
        viewer: null,
        stanceToward: () => 'neutral',
        playerColourOf: roles.playerSlot,
      });
      const size = MARKER_SIZE_SCALES[filters.markerSize];
      plot.step(world, (x, y, mark, colour, part) =>
        stampMark(raster, x, y, mark, colour, pxPerMinimapPx, size, part),
      );
    }
    showRaster(dotMarks);
  };

  return {
    canvases: [roadMarks.canvas, dotMarks.canvas],
    resize(pxW, pxH, perMinimapPx) {
      pxPerMinimapPx = perMinimapPx;
      resizeMarks(roadMarks, pxW, pxH);
      resizeMarks(dotMarks, pxW, pxH);
      const raster = roadMarks.raster;
      roadRaster =
        raster === null ? null : createRoadRaster(raster, { bounds, scale: pxW / bounds.width, nodeWidth });
      drawRoads();
      drawDots();
    },
    showWorld(next) {
      world = next;
      drawDots();
    },
    roadsChanged(box) {
      for (let hy = box.minHy; hy <= box.maxHy; hy++) {
        for (let hx = box.minHx; hx <= box.maxHx; hx++) {
          const node = hy * nodeWidth + hx;
          if (roads[node] === IN_SET) laid.add(node);
          else laid.delete(node);
        }
      }
      network.revision++;
      // A stroke lays its road a stamp at a time; the raster is drawn once the task's stamps are in.
      if (roadsDue) return;
      roadsDue = true;
      queueMicrotask(drawRoads);
    },
    setFilters(next) {
      const before = filters;
      filters = next;
      if (next.layers.roads !== before.layers.roads) drawRoads();
      drawDots();
    },
  };
}
