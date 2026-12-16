import type { MapObjectsData } from '@open-northland/content/object-gfx/objects';
import { HALF_CELLS_PER_CELL, type NodeBox, PLACEMENT_STRIDE } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import {
  type CellBox,
  type ElevationField,
  type GroundWaveRows,
  halfCellToScreenX,
  halfCellToScreenY,
  screenToHalfCell,
  type Viewport,
} from '@open-northland/render';

/** The renderer's shore waves, as the editor writes them. */
export interface WaveSurface {
  setGroundWaveRows(lists: readonly GroundWaveRows[]): void;
  changeGroundWaves(box: Viewport, added: GroundWaveRows): void;
  reliftGroundWaves(box: Viewport, liftAt: (x: number, y: number) => number): void;
}

/**
 * The map's shore waves on the renderer. A wave is drawn at the lift its node had when it was made, so
 * where the heights change the waves standing there are lifted anew.
 */
export interface DrawnWaves {
  /** Draw the waves among `bands`, the landscape's lists. */
  load(bands: readonly MapObjectsData[]): Promise<void>;
  /** The heights changed inside `box`. */
  groundChanged(box: CellBox): void;
  /** The object lanes changed inside `box`: the waves standing there now are made, the ones gone are
   *  dropped, and the others stay as they are. */
  objectsChanged(box: NodeBox): void;
}

/** What the waves read of the map's landscape objects. */
export interface WaveLandscape {
  /** The type of the object on node `node`, row-major over the half-cell lattice; undefined for none. */
  typeAt(node: number): string | undefined;
  /** The level of the object on node `node`. */
  levelAt(node: number): number;
  /** Whether objects of `type` are shore waves. */
  isWave(type: string): boolean;
}

/** Makes the waves of a list's placements as rows, leaving out the placements `keep` refuses once the
 *  art loaded. */
export type WaveRowLoader = (
  objects: MapObjectsData,
  keep?: (placement: number) => boolean,
) => Promise<GroundWaveRows>;

/** A wave's quad reaches the ground of the cells beside its node. */
const WAVE_REACH_CELLS = 1;
const NO_WAVES: GroundWaveRows = { count: 0, x: [], y: [], lift: [], phase: [], look: [], looks: [] };

const overlaps = (a: NodeBox, b: NodeBox): boolean =>
  a.minHx <= b.maxHx && b.minHx <= a.maxHx && a.minHy <= b.maxHy && b.minHy <= a.maxHy;

/** The world box holding the anchors of exactly the nodes `minHx..maxHx` across and `minHy..maxHy` down. */
function anchorsOf(minHx: number, minHy: number, maxHx: number, maxHy: number): Viewport {
  return {
    minX: halfCellToScreenX(minHx, 0),
    minY: halfCellToScreenY(minHy),
    // An odd row's nodes stand half a node right of an even row's.
    maxX: halfCellToScreenX(maxHx, 1),
    maxY: halfCellToScreenY(maxHy),
  };
}

export function createDrawnWaves(
  surface: WaveSurface,
  loader: WaveRowLoader,
  elevation: Pick<ElevationField, 'liftAtNode'>,
  nodeWidth: number,
  landscape: WaveLandscape,
): DrawnWaves {
  /** Counts the loads asked, so only the newest one draws. */
  let loads = 0;
  const load = async (bands: readonly MapObjectsData[]): Promise<void> => {
    const asked = ++loads;
    const lists: GroundWaveRows[] = [];
    for (const objects of bands) {
      const rows = await loader(objects);
      if (asked !== loads) return;
      lists.push(rows);
    }
    surface.setGroundWaveRows(lists);
  };
  const liftAt = (x: number, y: number): number => {
    const node = screenToHalfCell(x, y);
    return elevation.liftAtNode(node.col, node.row);
  };
  /** The box loads not drawn yet, each with the promise of its drawing. */
  const pending = new Set<{ readonly box: NodeBox; readonly drawn: Promise<void> }>();
  return {
    load,
    objectsChanged(box) {
      const types: string[] = [];
      const placements: number[] = [];
      const levels: number[] = [];
      const nodes: number[] = [];
      for (let hy = box.minHy; hy <= box.maxHy; hy++) {
        for (let hx = box.minHx; hx <= box.maxHx; hx++) {
          const node = hy * nodeWidth + hx;
          const type = landscape.typeAt(node);
          if (type === undefined || !landscape.isWave(type)) continue;
          let index = types.indexOf(type);
          if (index < 0) index = types.push(type) - 1;
          placements.push(hx, hy, index);
          levels.push(landscape.levelAt(node));
          nodes.push(node);
        }
      }
      const anchors = anchorsOf(box.minHx, box.minHy, box.maxHx, box.maxHy);
      // A box's waves replace those of the loads asked before over its nodes, never the other way
      // round: it draws only once each of them has drawn.
      const earlier = [...pending].filter((load) => overlaps(load.box, box)).map((load) => load.drawn);
      if (nodes.length === 0 && earlier.length === 0) {
        surface.changeGroundWaves(anchors, NO_WAVES);
        return;
      }
      // A wave changed again while its art loaded is made by that later change.
      const keep = (placement: number): boolean =>
        landscape.typeAt(nodes[placement] ?? -1) ===
        types[placements[placement * PLACEMENT_STRIDE + 2] ?? -1];
      const made =
        nodes.length === 0
          ? Promise.resolve(NO_WAVES)
          : loader({ types, placements, levels }, keep).catch((error: unknown) => {
              diag.warn('content', `shore waves not drawn again: ${String(error)}`);
              return null;
            });
      const entry = {
        box,
        drawn: Promise.all([made, ...earlier])
          .then(([rows]) => {
            if (rows === null) return;
            surface.changeGroundWaves(anchors, rows);
            // The heights may have changed while the loads before drew.
            if (earlier.length > 0 && rows.count > 0) surface.reliftGroundWaves(anchors, liftAt);
          })
          // A draw that throws must not hold the later loads over its nodes for good.
          .catch((error: unknown) => diag.warn('content', `shore waves not drawn again: ${String(error)}`))
          .finally(() => pending.delete(entry)),
      };
      pending.add(entry);
    },
    groundChanged(box) {
      const minHx = Math.max(0, (box.minCol - WAVE_REACH_CELLS) * HALF_CELLS_PER_CELL);
      const maxHx = Math.min(nodeWidth - 1, (box.maxCol + WAVE_REACH_CELLS + 1) * HALF_CELLS_PER_CELL - 1);
      const minHy = Math.max(0, (box.minRow - WAVE_REACH_CELLS) * HALF_CELLS_PER_CELL);
      const maxHy = (box.maxRow + WAVE_REACH_CELLS + 1) * HALF_CELLS_PER_CELL - 1;
      surface.reliftGroundWaves(anchorsOf(minHx, minHy, maxHx, maxHy), liftAt);
    },
  };
}
