import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundLattice,
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexDistanceBetween,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  MapsIndex,
} from '@open-northland/data';
import { MetaDocument, mapIdOfStem } from '@open-northland/data/map-format';
import {
  decodeFishSwarms,
  decodeMapDat,
  decodeMapSize,
  findChunk,
  type MapDatFishSwarm,
  unpackMapLayer,
} from '@open-northland/formats/mapdat/index';
import { MAP_DAT_FILE } from '@open-northland/map-import';
import { systems } from '@open-northland/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import { contentDir, hasRealIr, mapIds, mapsDir, servedStem, servedTerrain } from '../helpers.js';

/**
 * The continents the loader computes against the `lmco` lane and the fish table of each map's
 * original `map.dat` in the data pack. Only the partition matters: no reader needs the original's
 * numbers. `npm run test:pipeline` names the pack in `ON_DATA_ROOT`; without it this file skips.
 */

const dataRoot = process.env.ON_DATA_ROOT;
/** The data pack's trees, as docs/DATA-PACK.md lays them out. */
const BASE_DIR = 'base';
const CAMPAIGNS_DIR = 'campaigns';
const CAMPAIGN_FILE = 'campaign.json';
const CAMPAIGN_MAPS_DIR = 'maps';

/** Lowering every map and reading its source; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;
/** The fewest maps and sub-maps whose continents split the nodes as `lmco` does, and the least share
 *  of nodes the rest agree on. */
const SAME_PARTITION_MAPS = 151;
const PARTITION_FLOOR = 0.9897;
/**
 * The maps whose fishing changes when a swarm takes the continent at its node instead of the number
 * its fish table stores, and how many of their swarms no fisher reaches with the stored number but
 * one does with the computed one. On `saracen_2` and `magiczny_las` a swarm fished today from
 * neighbouring water is fished from its own.
 */
const FISHABLE_AT_LOAD: Readonly<Record<string, number>> = {
  gringo: 82,
  wielka_kolonizacja_iii_1_0: 81,
  wielka_kolonizacja_ii_1_1: 46,
  'wonder-campaign_03_06': 36,
  straznicypolnocy: 35,
  'saracen_2.sub-s1': 26,
  boso_przez_swiat: 18,
  'wonder-campaign_03_07': 17,
  saracen_2: 16,
  multiplayer_02_06_ressourcen: 15,
  niezwykla_wyprawa: 14,
  w_oku_niepewnosci: 11,
  piracka_utopia_1_0: 10,
  singleplayer_02_05: 7,
  kraina_tysisca_jezior_1_1: 6,
  'kraina_starych_bohaterow.sub-s1': 4,
  wybrzeze_czarow: 3,
  przekleta_dolina: 2,
  weinachten_2002: 2,
  lowcypustyni2: 1,
  singleplayer_03_03: 1,
  magiczny_las: 0,
};

interface CampaignFiles {
  readonly maps: readonly { readonly id: string; readonly shared: Readonly<Record<string, string>> }[];
}

/** The pack's `map.dat` that the map recorded as converted from `folder` came from. */
function sourceMapDat(root: string, folder: string): string {
  const [namespace, campaign = '', map = ''] = folder.split('/');
  if (namespace === CAMPAIGNS_DIR) {
    const dir = join(root, CAMPAIGNS_DIR, campaign);
    const files = JSON.parse(readFileSync(join(dir, CAMPAIGN_FILE), 'utf8')) as CampaignFiles;
    const shared = files.maps.find(({ id }) => id === map)?.shared[MAP_DAT_FILE];
    if (shared === undefined) throw new Error(`${folder}: ${CAMPAIGN_FILE} lists no ${MAP_DAT_FILE}`);
    return join(dir, CAMPAIGN_MAPS_DIR, map, shared);
  }
  const dir = join(root, BASE_DIR, folder);
  const file = readdirSync(dir).find((name) => name.toLowerCase() === MAP_DAT_FILE);
  if (file === undefined) throw new Error(`${folder}: no ${MAP_DAT_FILE}`);
  return join(dir, file);
}

/** The original's continent per node and its fish table. */
interface StoredContinents {
  readonly continents: Uint8Array;
  readonly fish: readonly MapDatFishSwarm[];
}

/** The source folder of each served map and sub-map: a map's meta records its own, and the listing
 *  row of a map that joined sub-maps records theirs. */
function sourceFolders(stems: readonly string[]): ReadonlyMap<string, string> {
  const index = MapsIndex.parse(JSON.parse(readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8')));
  const folders = new Map(
    index.flatMap((entry) =>
      (entry.joined?.subMaps ?? []).map(({ id, folder }) => [servedStem(entry.id, id), folder] as const),
    ),
  );
  for (const stem of stems) {
    if (mapIdOfStem(stem) !== stem) continue;
    const { origin } = MetaDocument.parse(
      JSON.parse(readFileSync(resolve(mapsDir(), `${stem}.meta.json`), 'utf8')),
    );
    if (origin.kind === 'original' && origin.folder !== undefined) folders.set(stem, origin.folder);
  }
  return folders;
}

function storedContinents(root: string, id: string, folder: string | undefined): StoredContinents {
  if (folder === undefined) throw new Error(`${id}: no source folder recorded`);
  const map = decodeMapDat(readFileSync(sourceMapDat(root, folder)));
  const size = decodeMapSize(map);
  const lane = findChunk(map, 'lmco');
  if (lane === undefined) throw new Error(`${id}: ${folder} stores no continents`);
  const fish = findChunk(map, 'lafm');
  return {
    continents: unpackMapLayer(lane, size.width * HALF_CELLS_PER_CELL * size.height * HALF_CELLS_PER_CELL)
      .cells,
    fish: fish === undefined ? [] : decodeFishSwarms(fish),
  };
}

/**
 * The nodes on which two labellings agree once each label of `computed` is paired with the label of
 * `stored` it shares most nodes with, largest pairs first and each label in one pair only.
 */
function agreeingNodes(computed: ArrayLike<number>, stored: ArrayLike<number>): number {
  const shared = new Map<string, { readonly a: number; readonly b: number; count: number }>();
  for (let i = 0; i < computed.length; i++) {
    const a = computed[i] ?? 0;
    const b = stored[i] ?? 0;
    const key = `${a}:${b}`;
    const pair = shared.get(key);
    if (pair === undefined) shared.set(key, { a, b, count: 1 });
    else pair.count++;
  }
  const pairs = [...shared.values()].sort((x, y) => y.count - x.count || x.a - y.a || x.b - y.b);
  const pairedA = new Set<number>();
  const pairedB = new Set<number>();
  let agreeing = 0;
  for (const { a, b, count } of pairs) {
    if (pairedA.has(a) || pairedB.has(b)) continue;
    pairedA.add(a);
    pairedB.add(b);
    agreeing += count;
  }
  return agreeing;
}

/** A water node beside land a walker can leave, where a fisher stands to cast. */
function isShoreWater(lattice: GroundLattice, node: number, nodeWidth: number, nodeHeight: number): boolean {
  if (lattice.kinds[node] !== GROUND_WATER) return false;
  const hx = node % nodeWidth;
  const hy = (node - hx) / nodeWidth;
  for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
    const x = hexEdgeNeighbourX(hx, hy, edge);
    const y = hexEdgeNeighbourY(hy, edge);
    if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
    const next = y * nodeWidth + x;
    if (lattice.kinds[next] === GROUND_LAND && lattice.edges[next] !== 0) return true;
  }
  return false;
}

/** What labelling a map's fish swarms at load changes. */
interface FishOutcome {
  /** Swarms no shore within a fisher's reach matches with the stored number, but one does now. */
  readonly fishable: number;
  /** Swarms some shore matches with the stored number and none now. */
  readonly lost: number;
  /** Whether any swarm is matched by another set of shore nodes. */
  readonly changed: boolean;
}

function fishOutcome(
  stored: StoredContinents,
  width: number,
  height: number,
  lattice: GroundLattice,
  continents: readonly number[],
): FishOutcome {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  const reach = systems.FISH_SHORE_SEARCH_RADIUS;
  let fishable = 0;
  let lost = 0;
  let changed = false;
  for (const swarm of stored.fish) {
    const computed = continents[swarm.hy * nodeWidth + swarm.hx];
    let before = 0;
    let after = 0;
    for (let y = Math.max(0, swarm.hy - reach); y <= Math.min(nodeHeight - 1, swarm.hy + reach); y++) {
      for (let x = Math.max(0, swarm.hx - reach); x <= Math.min(nodeWidth - 1, swarm.hx + reach); x++) {
        const node = y * nodeWidth + x;
        if (hexDistanceBetween(x, y, swarm.hx, swarm.hy) >= reach) continue;
        if (!isShoreWater(lattice, node, nodeWidth, nodeHeight)) continue;
        const matchedBefore = stored.continents[node] === swarm.continent;
        const matchedAfter = continents[node] === computed;
        if (matchedBefore) before++;
        if (matchedAfter) after++;
        if (matchedBefore !== matchedAfter) changed = true;
      }
    }
    if (before === 0 && after > 0) fishable++;
    if (before > 0 && after === 0) lost++;
  }
  return { fishable, lost, changed };
}

/** What computing one map's continents showed. */
interface MapContinents {
  readonly id: string;
  readonly nodes: number;
  readonly agreeing: number;
  readonly fish: FishOutcome;
}

function mapContinents(root: string, id: string, folder: string | undefined): MapContinents {
  const stored = storedContinents(root, id, folder);
  const { width, height, lattice, continents } = servedTerrain(id);
  return {
    id,
    nodes: continents.length,
    agreeing: agreeingNodes(continents, stored.continents),
    fish: fishOutcome(stored, width, height, lattice, continents),
  };
}

describe.runIf(hasRealIr() && existsSync(mapsDir()) && dataRoot !== undefined && existsSync(dataRoot))(
  "continents of the content maps against the original's",
  () => {
    let maps: readonly MapContinents[] = [];
    beforeAll(() => {
      const stems = mapIds();
      const folders = sourceFolders(stems);
      maps = stems.map((id) => mapContinents(dataRoot ?? '', id, folders.get(id)));
    }, CORPUS_TIMEOUT_MS);

    it('split the nodes as the stored continents do on nearly every map', () => {
      const differing = maps.filter(({ nodes, agreeing }) => agreeing < nodes);
      expect(maps.length - differing.length).toBeGreaterThanOrEqual(SAME_PARTITION_MAPS);
      for (const { id, nodes, agreeing } of differing)
        expect(agreeing / nodes, id).toBeGreaterThanOrEqual(PARTITION_FLOOR);
    });

    it('make the swarms of a stale fish table fishable and leave every other swarm as it is', () => {
      const changed = maps.filter(({ fish }) => fish.changed);
      expect(Object.fromEntries(changed.map(({ id, fish }) => [id, fish.fishable]))).toEqual(
        FISHABLE_AT_LOAD,
      );
      expect(maps.filter(({ fish }) => fish.lost > 0).map(({ id }) => id)).toEqual([]);
    });
  },
);
