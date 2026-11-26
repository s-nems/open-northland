import { HALF_CELLS_PER_CELL, PLACEMENT_STRIDE } from '@open-northland/data';
import type { CellBox, ElevationField, GroundWave } from '@open-northland/render';
import type { LoadedGroundWaves } from '../../../content/map/ground-waves.js';
import type { MapObjectsData } from '../../../content/object-gfx/objects.js';

/** The renderer's shore waves, as the editor writes them. */
export interface WaveSurface {
  setGroundWaves(waves: readonly GroundWave[]): void;
}

/**
 * The map's shore waves on the renderer. A wave is drawn at the lift its node had when it was made, so
 * where the heights change the waves standing there are made again with the new lift.
 */
export interface DrawnWaves {
  /** Draw the waves among `objects`, the landscape's list. */
  load(objects: MapObjectsData): Promise<void>;
  /** The heights changed inside `box`. */
  groundChanged(box: CellBox): void;
}

/** A wave's quad reaches the ground of the cells beside its node. */
const WAVE_REACH_CELLS = 1;

export function createDrawnWaves(
  surface: WaveSurface,
  loader: (objects: MapObjectsData) => Promise<LoadedGroundWaves>,
  elevation: Pick<ElevationField, 'liftAtNode'>,
  nodeWidth: number,
): DrawnWaves {
  /** Each wave by the node it stands on, in the order the renderer draws them. */
  const byNode = new Map<number, GroundWave>();
  return {
    async load(objects) {
      const { byPlacement } = await loader(objects);
      byNode.clear();
      for (const [placement, wave] of byPlacement) {
        const hx = objects.placements[placement * PLACEMENT_STRIDE] ?? 0;
        const hy = objects.placements[placement * PLACEMENT_STRIDE + 1] ?? 0;
        byNode.set(hy * nodeWidth + hx, wave);
      }
      surface.setGroundWaves([...byNode.values()]);
    },
    groundChanged(box) {
      if (byNode.size === 0) return;
      const minHx = Math.max(0, (box.minCol - WAVE_REACH_CELLS) * HALF_CELLS_PER_CELL);
      const maxHx = Math.min(nodeWidth - 1, (box.maxCol + WAVE_REACH_CELLS + 1) * HALF_CELLS_PER_CELL - 1);
      const minHy = Math.max(0, (box.minRow - WAVE_REACH_CELLS) * HALF_CELLS_PER_CELL);
      const maxHy = (box.maxRow + WAVE_REACH_CELLS + 1) * HALF_CELLS_PER_CELL - 1;
      let moved = false;
      const follow = (node: number, wave: GroundWave, hx: number, hy: number): void => {
        const lift = elevation.liftAtNode(hx, hy);
        if (lift === (wave.lift ?? 0)) return;
        byNode.set(node, { ...wave, lift });
        moved = true;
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
      if (moved) surface.setGroundWaves([...byNode.values()]);
    },
  };
}
