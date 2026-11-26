import { HALF_CELLS_PER_CELL, type TerrainMapFile } from '../../schema/maps/terrain/file.js';
import type { MapFishSwarm } from '../../schema/maps/terrain/fish.js';
import { PLACEMENT_STRIDE, type TerrainObjects } from '../../schema/maps/terrain/layers.js';
import { NO_CONTINENT } from '../derive/continents.js';
import { derivedLanes, type GroundTable, groundLatticeOf } from '../derive/index.js';
import type { DecodedTerrain } from '../terrain-lanes.js';

/**
 * The game's terrain of a decoded terrain document whose ground reads through `grounds`: the lanes as
 * plain arrays, the objects as placement triples, the continents, shade and roughness computed over
 * one ground lattice with the document's exceptions written over them, each fish swarm labelled
 * with the continent at its node, and the painted road nodes.
 */
export function lowerTerrain(terrain: DecodedTerrain, grounds: GroundTable): TerrainMapFile {
  const { width, height, ground, transitions } = terrain;
  const lattice = groundLatticeOf(width, height, ground, grounds);
  const { continents, shade, roughness } = derivedLanes(terrain, grounds, lattice.kinds);
  return {
    width,
    height,
    ground: { patterns: ground.patterns, a: Array.from(ground.a), b: Array.from(ground.b) },
    transitions: {
      types: transitions.records,
      a1: Array.from(transitions.a1),
      b1: Array.from(transitions.b1),
      a2: Array.from(transitions.a2),
      b2: Array.from(transitions.b2),
    },
    objects: lowerObjects(terrain),
    elevation: Array.from(terrain.elevation),
    brightness: Array.from(shade),
    ...(terrain.tints === undefined ? {} : { tints: Array.from(terrain.tints) }),
    continents: Array.from(continents),
    roughness: Array.from(roughness),
    fishSwarms: labelledFish(terrain, continents),
    roads: Array.from(terrain.roads.nodes),
    lattice,
  };
}

/** The object list as `[hx, hy, typeIndex]` triples in node order, an owner per object, null when it
 *  has none. */
function lowerObjects({ width, objects }: DecodedTerrain): TerrainObjects {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const count = objects.nodes.length;
  const placements = new Array<number>(count * PLACEMENT_STRIDE);
  const owners = new Array<number | null>(count).fill(null);
  // The owned nodes are an ascending subset of the object nodes, so one cursor walks them.
  let owned = 0;
  for (let i = 0; i < count; i++) {
    const node = objects.nodes[i] ?? 0;
    const hx = node % nodeWidth;
    placements[i * PLACEMENT_STRIDE] = hx;
    placements[i * PLACEMENT_STRIDE + 1] = (node - hx) / nodeWidth;
    placements[i * PLACEMENT_STRIDE + 2] = objects.type[i] ?? 0;
    if (objects.owners.nodes[owned] !== node) continue;
    owners[i] = objects.owners.seats[owned] ?? null;
    owned++;
  }
  return { types: objects.types, placements, levels: Array.from(objects.level), owners };
}

/**
 * Each swarm with the continent at its node. Original behavior: a swarm keeps the continent number
 * stored with it, so a swarm stored with another water's number is unreachable there for every fisher;
 * labelling at the node makes it fishable, a deliberate difference, unconfirmed against the running
 * original.
 */
function labelledFish({ width, fish }: DecodedTerrain, continents: Uint32Array): MapFishSwarm[] {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  return fish.map(({ hx, hy, count }) => ({
    hx,
    hy,
    count,
    continent: continents[hy * nodeWidth + hx] ?? NO_CONTINENT,
  }));
}
