import type { GroundLattice } from '../../../ground-lattice.js';
import type { MapFishSwarm } from './fish.js';
import type { TerrainGround, TerrainObjects, TerrainTransitions } from './layers.js';

/**
 * A map's terrain as the game reads it: the terrain document (`@open-northland/data/map-format`)
 * lowered by `lowerTerrain`, its lanes as plain arrays, its computed lanes with the document's
 * exceptions written over them. Cell lanes are row-major over `width x height`, node lanes over the
 * `2W x 2H` half-cell lattice. The sim reads the ground, the lattice, `elevation`, `tints`,
 * `continents`, `roughness`, the fish and the roads; render reads the ground, the overlays, `elevation`,
 * `brightness` and `tints`.
 */
export interface TerrainMapFile {
  /** Map width in cells. */
  readonly width: number;
  /** Map height in cells. */
  readonly height: number;
  readonly ground: TerrainGround;
  readonly transitions: TerrainTransitions;
  readonly objects: TerrainObjects;
  /** Per-cell terrain height, 0..255. */
  readonly elevation: readonly number[];
  /**
   * Per-cell slope shade, `BRIGHTNESS_NEUTRAL` on flat ground: the engine's baked shading plane, slope
   * light and shadow plus the fade-to-black map border.
   */
  readonly brightness: readonly number[];
  /** The map author's vertex colour, one `vertexcolors` palette index per cell, 0 neutral; absent when
   *  no cell is tinted. The sim starts its tint state from it. */
  readonly tints?: readonly number[];
  /** Per node: 0 where no continent is, else the continent's number from 1. */
  readonly continents: readonly number[];
  /**
   * Per node walking roughness: what a human's step off the node costs in ticks is linear in it (`sim`
   * `walkStepTicks`), and the same value wears its shoes or, barefoot, its food bar.
   */
  readonly roughness: readonly number[];
  /** The fish swarms, in authored order, each labelled with the continent at its node. */
  readonly fishSwarms: readonly MapFishSwarm[];
  /** The painted road nodes, ascending node ids. */
  readonly roads: readonly number[];
  /** The ground lattice the continents and roughness were computed over, which the collision reuses. */
  readonly lattice: GroundLattice;
}

/** The half-cell lattice is `2W x 2H` over a `W x H` cell map. */
export const HALF_CELLS_PER_CELL = 2;
