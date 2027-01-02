import {
  HALF_CELLS_PER_CELL,
  MIN_OBJECT_LEVEL,
  nameOfChestType,
  type VertexPalette,
} from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  derivedLanes,
  documentTransition,
  encodeTerrain,
  type GroundTable,
  groundLatticeOf,
  groundTable,
  inferMaterials,
  LaneError,
  type LaneExceptions,
  laneExceptions,
  MAP_FORMAT_VERSION,
  MAX_FISH_PER_SWARM,
  type MapConversionView,
  type MapId,
  type MaterialTable,
  materialTable,
  NO_OVERLAY,
  TerrainDocument,
} from '@open-northland/map-format';
import { spelledNow } from '../legacy-spellings.js';
import type { MapDatTerrainFile } from './index.js';
import { PLACEMENT_FIELDS } from './objects.js';
import { cellColours } from './vertex-colours.js';

/** The lanes of a decoded `map.dat` the lift reads. */
type LiftedLanes = Pick<
  MapDatTerrainFile,
  | 'width'
  | 'height'
  | 'ground'
  | 'transitions'
  | 'objects'
  | 'elevation'
  | 'brightness'
  | 'roughness'
  | 'tints'
  | 'fishSwarms'
>;

/** The name a dictionary entry `map.dat` leaves empty takes, numbered on where the map holds it: a
 *  name no pack record has, so the entry stays as unknown to the game as before. */
const UNNAMED = 'unnamed';
const FIRST_REPEAT = 2;

/** `names` with each empty one named {@link UNNAMED}, unique in the list, with a warning: a
 *  dictionary of the format names every entry. */
function namedEntries(names: readonly string[], what: string, warn: (message: string) => void): string[] {
  const taken = new Set(names);
  return names.map((name, at) => {
    if (name !== '') return name;
    let unique = UNNAMED;
    for (let repeat = FIRST_REPEAT; taken.has(unique); repeat++) unique = `${UNNAMED} ${repeat}`;
    taken.add(unique);
    warn(`${what} entry ${at} of map.dat has no name and is named ${unique}, which no pack record has`);
    return unique;
  });
}

/** The content tables the lift reads, each built once from the conversion view. */
export interface TerrainTables {
  readonly materials: MaterialTable;
  readonly grounds: GroundTable;
  /** The landscape names a closed chest stands as. */
  readonly chests: ReadonlySet<string>;
  /** The colour of each vertex colour index. */
  readonly palette: VertexPalette;
}

/** The tables of `view`, built once for every map a conversion lifts. */
export function terrainTables(view: MapConversionView): TerrainTables {
  return {
    materials: materialTable(view),
    grounds: groundTable(view),
    chests: new Set(view.chests),
    palette: view.vertexPalette,
  };
}

/** One original map's decoded terrain, its objects already corrected and edited. */
export interface TerrainSource {
  readonly id: MapId;
  readonly terrain: LiftedLanes;
  /** The painted road's nodes, ascending. */
  readonly roads: Uint32Array;
}

/**
 * The v1 terrain document of an original map, its materials inferred over `tables.materials` and its
 * ground patterns, transitions and object types spelled as the pack spells them now. `shade` and
 * `roughness` hold the cells and nodes whose stored `embr` and `lmpr` values differ from
 * the rules', over `tables.grounds`; a map without either lane holds none. A map without elevation
 * lifts flat; a ground pattern of no material, a dictionary entry without a name and a fish swarm off
 * the lattice go to `warn`, as does a vertex colour the palette lacks. Each authored vertex colour
 * index becomes its colour. Throws (`mapdat:` prefix) on a map
 * without ground, objects without levels, or lanes the document refuses.
 */
export function liftTerrain(
  { id, terrain, roads }: TerrainSource,
  { materials, grounds, chests, palette }: TerrainTables,
  warn: (message: string) => void,
): TerrainDocument {
  const { width, height, ground, transitions } = terrain;
  if (ground === undefined) throw new Error('mapdat: no ground lanes, which a terrain document needs');
  const patterns = namedEntries(
    ground.patterns.map((name) => spelledNow('patterns', name)),
    'ground pattern',
    warn,
  );
  const unknown = patterns.filter((name) => materials.materialOf(name) === undefined);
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
    materials: inferMaterials({ width, height, names: patterns, a: ground.a, b: ground.b }, materials),
    ground: { names: patterns, a: Uint16Array.from(ground.a), b: Uint16Array.from(ground.b) },
    transitions: {
      names: namedEntries(
        (transitions?.types ?? []).map((name) => spelledNow('transitions', name)),
        'transition',
        warn,
      ),
      layers: [
        { a: overlay(transitions?.a1), b: overlay(transitions?.b1) },
        { a: overlay(transitions?.a2), b: overlay(transitions?.b2) },
      ],
    },
    elevation: terrain.elevation === undefined ? new Uint8Array(cells) : Uint8Array.from(terrain.elevation),
    ...(terrain.tints === undefined ? {} : { tints: cellColours(terrain.tints, palette, warn) }),
    shade: { cells: new Uint32Array(0), values: new Uint8Array(0) },
    roughness: { nodes: new Uint32Array(0), values: new Uint8Array(0) },
    roads: { nodes: roads },
    objects: liftObjects(terrain, chests, warn),
    fish: fishOnLattice(terrain, warn),
    picks: { transitions: new Uint32Array(0) },
  };
  const computed = derivedLanes(
    lifted,
    grounds,
    groundLatticeOf(width, height, lifted.ground, grounds).kinds,
  );
  const shade = exceptionsOf(computed.shade, terrain.brightness);
  const roughness = exceptionsOf(computed.roughness, terrain.roughness);
  const document = encodeTerrain({
    ...lifted,
    shade: { cells: shade.indexes, values: shade.values },
    roughness: { nodes: roughness.indexes, values: roughness.values },
  });
  const refusal = documentRefusal(document);
  if (refusal !== null) throw new Error(`mapdat: the map makes no valid terrain document: ${refusal}`);
  return document;
}

/** Where a stored lane differs from its rule; none when the map does not store the lane. */
function exceptionsOf(computed: Uint8Array, stored: readonly number[] | undefined): LaneExceptions {
  return laneExceptions(computed, stored ?? computed);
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

/** The fish swarms on the map's lattice; one past it, which nobody can fish, is left out with a
 *  warning, and one authored above the stock a swarm holds starts full, with a warning. */
function fishOnLattice({ width, height, fishSwarms = [] }: LiftedLanes, warn: (message: string) => void) {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  const kept = fishSwarms.filter(({ hx, hy }) => hx >= 0 && hy >= 0 && hx < nodeWidth && hy < nodeHeight);
  const off = fishSwarms.length - kept.length;
  if (off > 0) warn(`${off} fish swarm(s) off the map's lattice left out`);
  const overfull = kept.filter(({ count }) => count > MAX_FISH_PER_SWARM).length;
  if (overfull > 0)
    warn(`${overfull} fish swarm(s) above ${MAX_FISH_PER_SWARM} fish start with ${MAX_FISH_PER_SWARM}`);
  return kept.map((swarm) => ({ ...swarm, count: Math.min(swarm.count, MAX_FISH_PER_SWARM) }));
}

/**
 * The placement triples as an object list keyed by node, with their levels and owners as columns, and
 * the contents of each chest, of the names `chestNames` holds, by the name of its `lmlv` number. A chest
 * of a number the chest table lacks keeps it as its level, which hands out nothing, with a warning.
 */
function liftObjects(
  { width, objects }: LiftedLanes,
  chestNames: ReadonlySet<string>,
  warn: (message: string) => void,
): DecodedTerrain['objects'] {
  const placements = objects?.placements ?? [];
  const count = placements.length / PLACEMENT_FIELDS;
  const stored = objects?.levels;
  if (stored === undefined && count > 0)
    throw new Error('mapdat: the landscape objects have no lmlv levels, which a terrain document needs');
  const names = namedEntries(
    (objects?.types ?? []).map((name) => spelledNow('landscape', name)),
    'landscape object',
    warn,
  );
  const nodes = new Uint32Array(count);
  const types = new Uint16Array(count);
  const levels = Uint8Array.from(stored ?? []);
  const ownerNodes: number[] = [];
  const seats: number[] = [];
  const chests: DecodedTerrain['objects']['chests'][number][] = [];
  const unknownChests = new Set<number>();
  const nodesPerRow = width * HALF_CELLS_PER_CELL;
  for (let i = 0; i < count; i++) {
    const at = i * PLACEMENT_FIELDS;
    const hx = placements[at] ?? 0;
    const hy = placements[at + 1] ?? 0;
    const node = hy * nodesPerRow + hx;
    nodes[i] = node;
    types[i] = placements[at + 2] ?? 0;
    if (chestNames.has(names[types[i] ?? 0] ?? '')) {
      const contents = nameOfChestType(levels[i] ?? 0);
      if (contents === undefined) unknownChests.add(levels[i] ?? 0);
      else {
        chests.push({ hx, hy, contents });
        levels[i] = MIN_OBJECT_LEVEL;
      }
    }
    const owner = objects?.owners?.[i] ?? null;
    if (owner === null) continue;
    ownerNodes.push(node);
    seats.push(owner);
  }
  let zeroLevels = 0;
  for (let i = 0; i < count; i++) {
    if (levels[i] !== 0) continue;
    zeroLevels++;
    levels[i] = MIN_OBJECT_LEVEL;
  }
  if (zeroLevels > 0)
    warn(`${zeroLevels} landscape object(s) at level 0 lifted at level ${MIN_OBJECT_LEVEL}`);
  if (unknownChests.size > 0)
    warn(
      `chests of a type the chest table lacks keep the number and hand out nothing: ${[...unknownChests].join(', ')}`,
    );
  return {
    names,
    nodes,
    types,
    levels,
    owners: { nodes: Uint32Array.from(ownerNodes), seats: Uint8Array.from(seats) },
    chests,
  };
}
