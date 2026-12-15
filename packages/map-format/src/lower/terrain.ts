import type { ContentNameAliases } from '@open-northland/data';
import {
  CHEST_TYPES,
  HALF_CELLS_PER_CELL,
  NEUTRAL_TINT,
  PLACEMENT_STRIDE,
  type TerrainMapFile,
  type TerrainObjects,
} from '@open-northland/data';
import { CONTENT_NAME_ALIASES, currentTerrain } from '../content/aliases.js';
import { derivedLanes, type GroundTable, groundLatticeOf } from '../derive/index.js';
import { type DecodedTerrain, objectIndexAt } from '../terrain/decoded.js';
import { plainArray } from './plain.js';

/**
 * The game's terrain of a decoded terrain document whose ground reads through `grounds`: the lanes as
 * plain arrays, the objects as placement triples, the continents, shade and roughness computed over
 * one ground lattice with the document's exceptions written over them, the fish swarms and the
 * painted road nodes with their kinds.
 */
export function lowerTerrain(
  stored: DecodedTerrain,
  grounds: GroundTable,
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): TerrainMapFile {
  const terrain = currentTerrain(stored, aliases);
  const { width, height, ground, transitions } = terrain;
  const lattice = groundLatticeOf(width, height, ground, grounds);
  const { continents, shade, roughness } = derivedLanes(terrain, grounds, lattice.kinds);
  return {
    width,
    height,
    ground: { patterns: ground.names, a: plainArray(ground.a), b: plainArray(ground.b) },
    transitions: {
      types: transitions.names,
      a1: plainArray(transitions.layers[0].a),
      b1: plainArray(transitions.layers[0].b),
      a2: plainArray(transitions.layers[1].a),
      b2: plainArray(transitions.layers[1].b),
    },
    objects: lowerObjects(width, terrain.objects),
    elevation: plainArray(terrain.elevation),
    brightness: plainArray(shade),
    ...(terrain.tints === undefined ? {} : { tints: plainArray(terrain.tints) }),
    continents: plainArray(continents),
    roughness: plainArray(roughness),
    fishSwarms: terrain.fish,
    ...lowerRoads(terrain),
    lattice,
  };
}

/** The painted road nodes, and their kinds where any is not stone. */
export function lowerRoads({
  roads,
}: Pick<DecodedTerrain, 'roads'>): Pick<TerrainMapFile, 'roads' | 'roadKinds'> {
  return {
    roads: plainArray(roads.nodes),
    ...(roads.kinds !== undefined &&
      roads.kinds.nodes.length > 0 && {
        roadKinds: {
          names: roads.kinds.names,
          nodes: plainArray(roads.kinds.nodes),
          values: plainArray(roads.kinds.values),
        },
      }),
  };
}

/** The object list of a terrain `width` cells wide as `[hx, hy, typeIndex]` triples in node order, a level
 *  per object, a chest's the number of its contents type, an owner per object, null when it has none,
 *  and a tint per object when any is tinted. */
export function lowerObjects(width: number, objects: DecodedTerrain['objects']): TerrainObjects {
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
    placements[i * PLACEMENT_STRIDE + 2] = objects.types[i] ?? 0;
    if (objects.owners.nodes[owned] !== node) continue;
    owners[i] = objects.owners.seats[owned] ?? null;
    owned++;
  }
  const levels = plainArray(objects.levels);
  for (const { hx, hy, contents } of objects.chests) {
    const at = objectIndexAt(objects.nodes, hy * nodeWidth + hx);
    if (at !== -1) levels[at] = CHEST_TYPES[contents];
  }
  const tinted = objects.tints;
  let tints: number[] | undefined;
  if (tinted !== undefined && tinted.nodes.length > 0) {
    tints = new Array<number>(count).fill(NEUTRAL_TINT);
    for (let i = 0; i < tinted.nodes.length; i++) {
      const at = objectIndexAt(objects.nodes, tinted.nodes[i] ?? 0);
      if (at !== -1) tints[at] = tinted.values[i] ?? NEUTRAL_TINT;
    }
  }
  const infiniteNodes = objects.infinite;
  let infinite: boolean[] | undefined;
  if (infiniteNodes !== undefined && infiniteNodes.length > 0) {
    infinite = new Array<boolean>(count).fill(false);
    for (let i = 0; i < infiniteNodes.length; i++) {
      const at = objectIndexAt(objects.nodes, infiniteNodes[i] ?? 0);
      if (at !== -1) infinite[at] = true;
    }
  }
  return {
    types: objects.names,
    placements,
    levels,
    owners,
    ...(tints !== undefined && { tints }),
    ...(infinite !== undefined && { infinite }),
  };
}
