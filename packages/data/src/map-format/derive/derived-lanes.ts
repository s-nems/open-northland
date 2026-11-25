import { HALF_CELLS_PER_CELL } from '../../schema/maps/terrain/file.js';
import { continentLabels } from './continents.js';
import type { GroundTable } from './ground.js';
import { type RoughnessSource, roughnessLane } from './roughness.js';
import { type ShadeSource, shadeLane } from './shade.js';

/** A lane's values where they differ from its rule: ascending indexes and the value at each. */
export interface LaneExceptions {
  readonly indexes: Uint32Array;
  readonly values: Uint8Array;
}

/** What a map's computed lanes are read from: its ground, heights and road, and the shade and
 *  roughness it holds beyond the rules. */
export interface DerivedSource extends ShadeSource, RoughnessSource {
  readonly shade: { readonly cells: ArrayLike<number>; readonly values: ArrayLike<number> };
  readonly roughness: { readonly nodes: ArrayLike<number>; readonly values: ArrayLike<number> };
}

/** The lanes a map does not store but its loader computes. */
export interface DerivedLanes {
  /** Per node of the `2W x 2H` lattice: 0 where no continent is, else the continent's number from 1. */
  readonly continents: Uint32Array;
  /** Per cell: the slope shade the ground is drawn with, `BRIGHTNESS_NEUTRAL` on flat ground. */
  readonly shade: Uint8Array;
  /** Per node: the walking roughness the simulation reads. */
  readonly roughness: Uint8Array;
}

/**
 * The continents, shade and roughness of `terrain`, its ground read through `table` and its lattice
 * holding the node kinds `kinds` (`groundLattice`), with the terrain's shade and roughness exceptions
 * written over the rules' values.
 */
export function derivedLanes(
  terrain: DerivedSource,
  table: GroundTable,
  kinds: ArrayLike<number>,
): DerivedLanes {
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const continents = continentLabels(kinds, nodeWidth, nodeHeight);
  const shade = shadeLane(terrain, table);
  const roughness = roughnessLane(terrain, table, kinds, continents);
  overwrite(shade, terrain.shade.cells, terrain.shade.values);
  overwrite(roughness, terrain.roughness.nodes, terrain.roughness.values);
  return { continents, shade, roughness };
}

/** Where `stored` differs from `computed`, the two lanes of one length. */
export function laneExceptions(computed: ArrayLike<number>, stored: ArrayLike<number>): LaneExceptions {
  const indexes: number[] = [];
  const values: number[] = [];
  for (let i = 0; i < computed.length; i++) {
    const value = stored[i] ?? 0;
    if (value === computed[i]) continue;
    indexes.push(i);
    values.push(value);
  }
  return { indexes: Uint32Array.from(indexes), values: Uint8Array.from(values) };
}

function overwrite(lane: Uint8Array, indexes: ArrayLike<number>, values: ArrayLike<number>): void {
  for (let i = 0; i < indexes.length; i++) lane[indexes[i] ?? 0] = values[i] ?? 0;
}
