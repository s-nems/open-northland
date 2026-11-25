import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundLattice,
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type TerrainMapFile,
} from '@open-northland/data';
import {
  derivedLanes,
  type GroundTable,
  groundLatticeOf,
  groundTable,
  mapConversionView,
} from '@open-northland/data/map-format';
import { hexDistanceBetween, systems } from '@open-northland/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import { contentDir, hasRealIr, rawIrUnderTest } from '../helpers.js';

/**
 * The continents the loader computes against the `lmco` lane and the fish table each content map
 * stores. Only the partition matters: no reader needs the original's numbers.
 */

/** Computing every map's lattice and continents; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;
/** The fewest maps whose continents split the nodes as `lmco` does, and the least share of nodes
 *  the rest agree on. */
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
  saracen_2_sub_1: 26,
  boso_przez_swiat: 18,
  'wonder-campaign_03_07': 17,
  saracen_2: 16,
  niezwykla_wyprawa: 14,
  w_oku_niepewnosci: 11,
  piracka_utopia_1_0: 10,
  kraina_tysisca_jezior_1_1: 6,
  kraina_starych_bohaterow_sub1: 4,
  wybrzeze_czarow: 3,
  przekleta_dolina: 2,
  lowcypustyni2: 1,
  magiczny_las: 0,
};

type ConversionRows = Parameters<typeof mapConversionView>[0];

const mapsDir = (): string => resolve(contentDir(), 'maps');

/** A map id is a dotless slug, so a dotted stem is a sidecar, not terrain. */
function mapIds(): string[] {
  return readdirSync(mapsDir())
    .filter((file) => file.endsWith('.json') && !file.slice(0, -'.json'.length).includes('.'))
    .map((file) => file.slice(0, -'.json'.length))
    .sort();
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

function fishOutcome(map: TerrainMapFile, lattice: GroundLattice, continents: Uint32Array): FishOutcome {
  const nodeWidth = map.width * HALF_CELLS_PER_CELL;
  const nodeHeight = map.height * HALF_CELLS_PER_CELL;
  const stored = map.continents ?? [];
  const reach = systems.FISH_SHORE_SEARCH_RADIUS;
  let fishable = 0;
  let lost = 0;
  let changed = false;
  for (const swarm of map.fishSwarms ?? []) {
    const computed = continents[swarm.hy * nodeWidth + swarm.hx];
    let before = 0;
    let after = 0;
    for (let y = Math.max(0, swarm.hy - reach); y <= Math.min(nodeHeight - 1, swarm.hy + reach); y++) {
      for (let x = Math.max(0, swarm.hx - reach); x <= Math.min(nodeWidth - 1, swarm.hx + reach); x++) {
        const node = y * nodeWidth + x;
        if (hexDistanceBetween(x, y, swarm.hx, swarm.hy) >= reach) continue;
        if (!isShoreWater(lattice, node, nodeWidth, nodeHeight)) continue;
        const matchedBefore = stored[node] === swarm.continent;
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

function mapContinents(id: string, grounds: GroundTable): MapContinents {
  const map = JSON.parse(readFileSync(resolve(mapsDir(), `${id}.json`), 'utf8')) as TerrainMapFile;
  if (map.ground === undefined || map.continents === undefined)
    throw new Error(`${id} serves no ground or continent lane`);
  const lattice = groundLatticeOf(map.width, map.height, map.ground, grounds);
  const none = { cells: [], nodes: [], values: [] };
  const { continents } = derivedLanes(
    { ...map, ground: map.ground, elevation: map.elevation ?? [], roads: none, shade: none, roughness: none },
    grounds,
    lattice.kinds,
  );
  return {
    id,
    nodes: continents.length,
    agreeing: agreeingNodes(continents, map.continents),
    fish: fishOutcome(map, lattice, continents),
  };
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('continents of the content maps', () => {
  let maps: readonly MapContinents[] = [];
  beforeAll(() => {
    const grounds = groundTable(mapConversionView(rawIrUnderTest() as ConversionRows));
    maps = mapIds().map((id) => mapContinents(id, grounds));
  }, CORPUS_TIMEOUT_MS);

  it('split the nodes as the stored continents do on nearly every map', () => {
    const differing = maps.filter(({ nodes, agreeing }) => agreeing < nodes);
    expect(maps.length - differing.length).toBeGreaterThanOrEqual(SAME_PARTITION_MAPS);
    for (const { id, nodes, agreeing } of differing)
      expect(agreeing / nodes, id).toBeGreaterThanOrEqual(PARTITION_FLOOR);
  });

  it('make the swarms of a stale fish table fishable and leave every other swarm as it is', () => {
    const changed = maps.filter(({ fish }) => fish.changed);
    expect(Object.fromEntries(changed.map(({ id, fish }) => [id, fish.fishable]))).toEqual(FISHABLE_AT_LOAD);
    expect(maps.filter(({ fish }) => fish.lost > 0).map(({ id }) => id)).toEqual([]);
  });
});
