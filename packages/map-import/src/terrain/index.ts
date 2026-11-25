import type { MapStaticObjects } from '@open-northland/formats/ini';
import {
  decodeFishSwarms,
  decodeMapDat,
  decodeMapSize,
  findChunk,
  HALF_CELLS_PER_CELL,
  lmltToTerrainMap,
  type MapDatTerrainMap,
  unpackMapLayer,
} from '@open-northland/formats/mapdat/index';
import { errorMessage } from '../errors.js';
import { continentsFromMapDat } from './continents.js';
import { type GroundLayer, groundFromMapDat } from './ground.js';
import type { DecodedMap } from './lane.js';
import { type ObjectsLayer, objectsFromMapDat } from './objects.js';
import { brightnessFromMapDat, elevationFromMapDat, tintsFromMapDat } from './per-cell.js';
import { roadsFromMapDat } from './roads.js';
import { roughnessFromMapDat } from './roughness.js';
import { shoreFromMapDat } from './shore.js';
import { type TransitionsLayer, transitionsFromMapDat } from './transitions.js';

/** The emitted `maps/<id>.json` shape: the sim grid + the optional 1:1 render layers. */
export interface MapDatTerrainFile extends MapDatTerrainMap {
  /** Per-triangle ground patterns (`empa`/`empb` lanes, `eapd` names). */
  readonly ground?: GroundLayer;
  /** Per-triangle transition overlays (`emt1..emt4` lanes, `eatd` names). */
  readonly transitions?: TransitionsLayer;
  /** Placed landscape objects (`emla` half-cell lane, `eald` names). */
  readonly objects?: ObjectsLayer;
  /** Per-cell terrain height (`lmhe` lane); omitted when the map lacks it. */
  readonly elevation?: number[];
  /** Per-cell baked brightness (`embr` lane); omitted when the map lacks it. */
  readonly brightness?: number[];
  /** Per-cell `lmms` band, the lane collapsed to the cell-centre node. */
  readonly shore?: number[];
  /** The author's vertex colour palette index per cell (`emvc` lane); omitted when no cell is tinted. */
  readonly tints?: number[];
  /** Raw `lmco` continent id per half-cell node. */
  readonly continents?: number[];
  /** `lmpr` walking roughness per half-cell node, 0..5 across the owned corpus (every owned map). */
  readonly roughness?: number[];
  /** Populated authored fish-swarm slots (`lafm`). */
  readonly fishSwarms?: Array<{ hx: number; hy: number; count: number }>;
  /** Authored entity placements (the sibling `map.cif`'s `StaticObjects` verbs). */
  readonly entities?: MapStaticObjects;
}

function layer<K extends keyof MapDatTerrainFile, T extends NonNullable<MapDatTerrainFile[K]>>(
  key: K,
  laneLabel: string,
  build: () => T | undefined,
  warn: (message: string) => void,
): { readonly [P in K]?: T } {
  let value: T | undefined;
  try {
    value = build();
  } catch (err) {
    warn(`${laneLabel} unreadable, emitting grid without that layer: ${errorMessage(err)}`);
    return {};
  }
  return value === undefined ? {} : ({ [key]: value } as { readonly [P in K]?: T });
}

/**
 * One `map.dat`'s bytes to the emitted `maps/<id>.json` value: the mandatory sim grid (`lsiz` dims and
 * the `lmlt` half-cell lane collapsed per cell) plus the optional render lanes. Throws a
 * `mapdat:`-prefixed error for a non-container or a missing/corrupt `lsiz`/`lmlt`; a corrupt render
 * lane only goes to `warn` and omits its layer, so a map whose grid decodes never disappears over its
 * enrichments. A grid over `maxCells` throws a `DecodeLimitError` before any lane is unpacked.
 */
export function mapDatToTerrain(
  bytes: Uint8Array,
  warn: (message: string) => void = () => {},
  maxCells = Number.POSITIVE_INFINITY,
): MapDatTerrainFile {
  const map = decodeMapDat(bytes);
  const size = decodeMapSize(map, maxCells);
  const lmlt = findChunk(map, 'lmlt');
  if (lmlt === undefined) {
    throw new Error('mapdat: no lmlt landscape-type chunk (cannot build the terrain grid)');
  }
  const terrain = lmltToTerrainMap(
    unpackMapLayer(lmlt, size.width * size.height * HALF_CELLS_PER_CELL),
    size,
  );
  const decoded: DecodedMap = { map, size };
  const fish = findChunk(map, 'lafm');
  const fishSwarms = fish === undefined ? undefined : decodeFishSwarms(fish);
  const strictContinents = fishSwarms !== undefined && fishSwarms.length > 0;
  const continents = continentsFromMapDat(decoded);
  if (strictContinents && continents === undefined) {
    throw new Error('mapdat: populated lafm fish table requires an lmco continent lane');
  }
  return {
    ...terrain,
    ...layer('ground', 'ground lanes', () => groundFromMapDat(decoded), warn),
    ...layer('transitions', 'transition lanes', () => transitionsFromMapDat(decoded), warn),
    ...layer('objects', 'object lanes', () => objectsFromMapDat(decoded), warn),
    ...layer('elevation', 'elevation lane', () => elevationFromMapDat(decoded), warn),
    ...layer('brightness', 'brightness lane', () => brightnessFromMapDat(decoded), warn),
    ...layer('shore', 'shore lane', () => shoreFromMapDat(decoded), warn),
    ...layer('tints', 'vertex colour lane', () => tintsFromMapDat(decoded), warn),
    ...(continents === undefined ? {} : { continents }),
    ...layer('roughness', 'roughness lane', () => roughnessFromMapDat(decoded), warn),
    ...(fishSwarms === undefined ? {} : { fishSwarms }),
  };
}

/** The painted road's nodes in one `map.dat` whose grid decodes; an unreadable road lane goes to
 *  `warn` and the map goes without its road. */
export function mapDatRoads(bytes: Uint8Array, warn: (message: string) => void): Uint32Array {
  const map = decodeMapDat(bytes);
  try {
    return roadsFromMapDat({ map, size: decodeMapSize(map) }, warn);
  } catch (err) {
    warn(`road lane unreadable, emitting the map without its road: ${errorMessage(err)}`);
    return new Uint32Array(0);
  }
}
