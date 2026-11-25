import { HALF_CELLS_PER_CELL, type TerrainMapFile } from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  documentTransition,
  encodeTerrain,
  inferMaterials,
  LaneError,
  MAP_FORMAT_VERSION,
  type MapId,
  type MaterialTable,
  NO_OVERLAY,
  TerrainDocument,
} from '@open-northland/data/map-format';
import { PLACEMENT_FIELDS } from './objects.js';

/** The lanes of a decoded terrain file the lift reads. */
type LiftedLanes = Pick<
  TerrainMapFile,
  'width' | 'height' | 'ground' | 'transitions' | 'objects' | 'elevation' | 'tints' | 'fishSwarms'
>;

/** One original map's decoded terrain, its objects already corrected and edited. */
export interface TerrainSource {
  readonly id: MapId;
  readonly terrain: LiftedLanes;
  /** The painted road's nodes, ascending. */
  readonly roads: Uint32Array;
}

/**
 * The v1 terrain document of an original map, its materials inferred over `materials`. Fish swarms
 * drop their continent and `shade` and `roughness` hold no exception: the loader computes those
 * lanes. A map without elevation lifts flat; a ground pattern of no material goes to `warn`. Throws
 * (`mapdat:` prefix) on a map without ground, objects without levels, or lanes the document refuses.
 */
export function liftTerrain(
  { id, terrain, roads }: TerrainSource,
  materials: MaterialTable,
  warn: (message: string) => void,
): TerrainDocument {
  const { width, height, ground, transitions } = terrain;
  if (ground === undefined) throw new Error('mapdat: no ground lanes, which a terrain document needs');
  const unknown = ground.patterns.filter((name) => materials.materialOf(name) === undefined);
  if (unknown.length > 0)
    warn(`ground patterns the content lacks or gives no edit group, lifted as void: ${unknown.join(', ')}`);
  const cells = width * height;
  const overlay = (lane: readonly number[] | undefined): Uint16Array => {
    const values = new Uint16Array(cells).fill(NO_OVERLAY);
    if (lane !== undefined) for (let i = 0; i < cells; i++) values[i] = documentTransition(lane[i] ?? 0);
    return values;
  };
  const lifted: DecodedTerrain = {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: id },
    width,
    height,
    materials: inferMaterials({ width, height, ...ground }, materials),
    ground: { patterns: ground.patterns, a: Uint16Array.from(ground.a), b: Uint16Array.from(ground.b) },
    transitions: {
      records: transitions?.types ?? [],
      a1: overlay(transitions?.a1),
      b1: overlay(transitions?.b1),
      a2: overlay(transitions?.a2),
      b2: overlay(transitions?.b2),
    },
    elevation: terrain.elevation === undefined ? new Uint8Array(cells) : Uint8Array.from(terrain.elevation),
    ...(terrain.tints === undefined ? {} : { tints: Uint8Array.from(terrain.tints) }),
    shade: { cells: new Uint32Array(0), values: new Uint8Array(0) },
    roughness: { nodes: new Uint32Array(0), values: new Uint8Array(0) },
    roads: { nodes: roads },
    objects: liftObjects(terrain),
    fish: (terrain.fishSwarms ?? []).map(({ hx, hy, count }) => ({ hx, hy, count })),
    picks: { transitions: new Uint32Array(0) },
  };
  const document = encodeTerrain(lifted);
  const refusal = documentRefusal(document);
  if (refusal !== null) throw new Error(`mapdat: the map makes no valid terrain document: ${refusal}`);
  return document;
}

/** Why the loader would refuse `document`, naming the field, or null when it reads it. */
function documentRefusal(document: TerrainDocument): string | null {
  const parsed = TerrainDocument.safeParse(document);
  if (!parsed.success)
    return parsed.error.issues.map(({ path, message }) => `${path.join('.')} ${message}`).join('; ');
  try {
    decodeTerrain(parsed.data);
  } catch (err) {
    if (err instanceof LaneError) return err.message;
    throw err;
  }
  return null;
}

/** The placement triples as an object list keyed by node, with their levels and owners as columns. */
function liftObjects({ width, objects }: LiftedLanes): DecodedTerrain['objects'] {
  const placements = objects?.placements ?? [];
  const count = placements.length / PLACEMENT_FIELDS;
  const levels = objects?.levels;
  if (levels === undefined && count > 0)
    throw new Error('mapdat: the landscape objects have no lmlv levels, which a terrain document needs');
  const nodes = new Uint32Array(count);
  const type = new Uint16Array(count);
  const ownerNodes: number[] = [];
  const seats: number[] = [];
  const nodesPerRow = width * HALF_CELLS_PER_CELL;
  for (let i = 0; i < count; i++) {
    const at = i * PLACEMENT_FIELDS;
    const node = (placements[at + 1] ?? 0) * nodesPerRow + (placements[at] ?? 0);
    nodes[i] = node;
    type[i] = placements[at + 2] ?? 0;
    const owner = objects?.owners?.[i] ?? null;
    if (owner === null) continue;
    ownerNodes.push(node);
    seats.push(owner);
  }
  return {
    types: objects?.types ?? [],
    nodes,
    type,
    level: Uint8Array.from(levels ?? []),
    owners: { nodes: Uint32Array.from(ownerNodes), seats: Uint8Array.from(seats) },
  };
}
