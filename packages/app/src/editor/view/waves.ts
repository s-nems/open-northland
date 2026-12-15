import { HALF_CELLS_PER_CELL, type NodeBox, PLACEMENT_STRIDE } from '@open-northland/data';
import type { CellBox, ElevationField, GroundWave } from '@open-northland/render';
import type { LoadedGroundWaves } from '../../content/map/ground-waves.js';
import type { MapObjectsData } from '../../content/object-gfx/objects.js';
import { diag } from '../../diag/index.js';

/** The renderer's shore waves, as the editor writes them. */
export interface WaveSurface {
  setGroundWaves(waves: readonly GroundWave[]): void;
  moveGroundWaves(moves: ReadonlyMap<GroundWave, GroundWave>): void;
}

/**
 * The map's shore waves on the renderer. A wave is drawn at the lift its node had when it was made, so
 * where the heights change the waves standing there are made again with the new lift.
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

/** A wave's quad reaches the ground of the cells beside its node. */
const WAVE_REACH_CELLS = 1;

export function createDrawnWaves(
  surface: WaveSurface,
  loader: (objects: MapObjectsData) => Promise<LoadedGroundWaves>,
  elevation: Pick<ElevationField, 'liftAtNode'>,
  nodeWidth: number,
  landscape: WaveLandscape,
): DrawnWaves {
  /** Each wave by the node it stands on, in the order the renderer draws them. */
  let byNode = new Map<number, GroundWave>();
  /** Counts the loads asked, so only the newest one draws. */
  let loads = 0;
  const load = async (bands: readonly MapObjectsData[]): Promise<void> => {
    const asked = ++loads;
    const found = new Map<number, GroundWave>();
    for (const objects of bands) {
      const { byPlacement } = await loader(objects);
      if (asked !== loads) return;
      // `forEach`, not an entries loop: that allocates a pair per wave, a large map's hundreds of thousands.
      byPlacement.forEach((wave, placement) => {
        const hx = objects.placements[placement * PLACEMENT_STRIDE] ?? 0;
        const hy = objects.placements[placement * PLACEMENT_STRIDE + 1] ?? 0;
        found.set(hy * nodeWidth + hx, wave);
      });
    }
    byNode = found;
    surface.setGroundWaves([...found.values()]);
  };
  return {
    load,
    objectsChanged(box) {
      const types: string[] = [];
      const placements: number[] = [];
      const levels: number[] = [];
      const nodes: number[] = [];
      let dropped = false;
      for (let hy = box.minHy; hy <= box.maxHy; hy++) {
        for (let hx = box.minHx; hx <= box.maxHx; hx++) {
          const node = hy * nodeWidth + hx;
          dropped = byNode.delete(node) || dropped;
          const type = landscape.typeAt(node);
          if (type === undefined || !landscape.isWave(type)) continue;
          let index = types.indexOf(type);
          if (index < 0) index = types.push(type) - 1;
          placements.push(hx, hy, index);
          levels.push(landscape.levelAt(node));
          nodes.push(node);
        }
      }
      if (dropped && nodes.length === 0) surface.setGroundWaves([...byNode.values()]);
      if (nodes.length === 0) return;
      void loader({ types, placements, levels }).then(
        ({ byPlacement }) => {
          for (const [placement, wave] of byPlacement) {
            const node = nodes[placement];
            // A wave changed again while its art loaded is made by that later change.
            if (
              node === undefined ||
              landscape.typeAt(node) !== types[placements[placement * PLACEMENT_STRIDE + 2] ?? -1]
            )
              continue;
            byNode.set(node, wave);
          }
          surface.setGroundWaves([...byNode.values()]);
        },
        (error: unknown) => diag.warn('content', `shore waves not drawn again: ${String(error)}`),
      );
    },
    groundChanged(box) {
      if (byNode.size === 0) return;
      const minHx = Math.max(0, (box.minCol - WAVE_REACH_CELLS) * HALF_CELLS_PER_CELL);
      const maxHx = Math.min(nodeWidth - 1, (box.maxCol + WAVE_REACH_CELLS + 1) * HALF_CELLS_PER_CELL - 1);
      const minHy = Math.max(0, (box.minRow - WAVE_REACH_CELLS) * HALF_CELLS_PER_CELL);
      const maxHy = (box.maxRow + WAVE_REACH_CELLS + 1) * HALF_CELLS_PER_CELL - 1;
      const moves = new Map<GroundWave, GroundWave>();
      const follow = (node: number, wave: GroundWave, hx: number, hy: number): void => {
        const lift = elevation.liftAtNode(hx, hy);
        if (lift === (wave.lift ?? 0)) return;
        const lifted = { ...wave, lift };
        byNode.set(node, lifted);
        moves.set(wave, lifted);
      };
      // The fewer of the two: the box's nodes, or the map's waves.
      if ((maxHx - minHx + 1) * (maxHy - minHy + 1) <= byNode.size) {
        for (let hy = minHy; hy <= maxHy; hy++) {
          for (let hx = minHx; hx <= maxHx; hx++) {
            const wave = byNode.get(hy * nodeWidth + hx);
            if (wave !== undefined) follow(hy * nodeWidth + hx, wave, hx, hy);
          }
        }
      } else {
        for (const [node, wave] of byNode) {
          const hx = node % nodeWidth;
          const hy = (node - hx) / nodeWidth;
          if (hx >= minHx && hx <= maxHx && hy >= minHy && hy <= maxHy) follow(node, wave, hx, hy);
        }
      }
      // Only the waves that moved go to the renderer, each in its own place.
      if (moves.size > 0) surface.moveGroundWaves(moves);
    },
  };
}
