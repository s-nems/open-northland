import { hexDistanceBetween, type MapNode } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import {
  type Block,
  buildingFit,
  buildingSearch,
  type DensityField,
  type FitContext,
  type Fitting,
  MISSES,
  type Miss,
  type NamedBlock,
  nodeBlock,
  nodeMiss,
  placeCovers,
  type Reach,
} from '../terrain/index.js';

type Place = ScriptDocument['places'][number];

/** A node of a search, with its hexes from where the search starts. */
export interface Candidate extends MapNode {
  readonly hexes: number;
}

/**
 * The nodes of a `width x height` lattice within `maxDistance` hexes of `centre`, nearest first, nodes
 * equally far in row order then column order: the same order on every call.
 */
export function candidatesNear(
  centre: MapNode,
  maxDistance: number,
  width: number,
  height: number,
): readonly Candidate[] {
  const rings: Candidate[][] = Array.from({ length: maxDistance + 1 }, () => []);
  const lastHy = Math.min(height - 1, centre.hy + maxDistance);
  const lastHx = Math.min(width - 1, centre.hx + maxDistance);
  for (let hy = Math.max(0, centre.hy - maxDistance); hy <= lastHy; hy++) {
    for (let hx = Math.max(0, centre.hx - maxDistance); hx <= lastHx; hx++) {
      const hexes = hexDistanceBetween(centre.hx, centre.hy, hx, hy);
      if (hexes <= maxDistance) rings[hexes]?.push({ hx, hy, hexes });
    }
  }
  return rings.flat();
}

/** Where a spot search looks and what it asks of each node besides fitting. */
export interface SpotQuery {
  readonly fitting: Fitting;
  readonly near: MapNode;
  readonly maxDistance: number;
  readonly count: number;
  readonly minSpacing: number;
  /** Reachability on foot from the start of the walk, null to ask none. */
  readonly reach: Reach | null;
  /** The continent label a spot must lie on, null for any. */
  readonly continent: number | null;
  /** The fewest nodes the continent or water body of a spot must hold, left out for any; a node of no
   *  body holds fewer than any. */
  readonly minBody?: { readonly nodes: number; bodyNodes(label: number): number };
  readonly avoid: readonly { readonly node: MapNode; readonly distance: number }[];
  /** Places a spot must lie outside, counted as avoided; left out for none. */
  readonly avoidPlaces?: readonly Place[];
  /** The fewest objects of a kind round a spot, counted by `field`; left out for any. */
  readonly among?: { readonly field: DensityField; readonly min: number };
}

export interface Spot extends Candidate {
  /** Steps on foot from the walk's start, null without `reach`. */
  readonly walk: number | null;
  readonly continent: number;
  /** A building's door, null for one without, and for anything but a building. */
  readonly door: MapNode | null;
  /** The objects of `among`'s kind round it, null without `among`. */
  readonly among: number | null;
}

/** A node where every requirement but one holds, nearest first; a fit of a person, building, vehicle
 *  or area names only the first reason it fails. */
export interface NearMiss extends Candidate {
  readonly miss: Miss;
}

export interface SpotSearch {
  readonly spots: readonly Spot[];
  /** Nodes looked at, nearest first, until enough spots were found. */
  readonly checked: number;
  /** Each node rejected counted once, under the first requirement it fails in {@link MISSES} order. */
  readonly misses: Readonly<Record<Miss, number>>;
  /** The nodes counted under `blocked`, by what blocks them. */
  readonly blocks: ReadonlyMap<Block, number>;
  /** Null when spots were found, or no node fails only one requirement. */
  readonly nearestMiss: NearMiss | null;
}

/** The nodes of a hexagon's rings round a node, six to a ring of each radius. */
const HEX_SIDES = 6;

/** The nodes within `hexes` of a node, off the map included: the node and its rings. */
export const discNodes = (hexes: number): number => 1 + (HEX_SIDES * hexes * (hexes + 1)) / 2;

/** The most nodes one search looks at, so the widest search on a large map answers within its call. An
 *  agent design value, deterministic where a clock is not. */
export const SPOT_SEARCH_NODES = 20_000;

/** The widest search, in hexes: the widest disc {@link SPOT_SEARCH_NODES} covers whole. */
export const MAX_SEARCH_HEXES = (() => {
  let hexes = 0;
  while (discNodes(hexes + 1) <= SPOT_SEARCH_NODES) hexes++;
  return hexes;
})();

/** Two misses are enough to know a node is no near miss. */
const ENOUGH_MISSES = 2;

/**
 * The nearest nodes within `query.maxDistance` (at most {@link MAX_SEARCH_HEXES}) of `query.near` where
 * `query.fitting` fits and every other requirement holds, at most `query.count`, in candidate order.
 * Spots of a building never overlap, and spots keep `minSpacing` hexes apart. Its cost is the nodes
 * looked at, at most {@link SPOT_SEARCH_NODES}, the editor's placement asked only of nodes whose ground
 * takes the unit, and one walk over the ground `query.reach` covers.
 */
export function searchSpots(context: FitContext, query: SpotQuery): SpotSearch {
  const { lattice } = context;
  const maxDistance = Math.min(query.maxDistance, MAX_SEARCH_HEXES);
  const candidates = candidatesNear(query.near, maxDistance, lattice.nodeWidth, lattice.nodeHeight);
  const misses = Object.fromEntries(MISSES.map((miss) => [miss, 0])) as Record<Miss, number>;
  const spots: Spot[] = [];
  const takenByBuildings = new Set<number>();
  const index = ({ hx, hy }: MapNode) => hy * lattice.nodeWidth + hx;
  const overlaps = (nodes: readonly MapNode[]) => nodes.some((node) => takenByBuildings.has(index(node)));
  const { fitting } = query;
  const buildings =
    fitting.kind === 'building' ? buildingSearch(context, fitting, query.near, overlaps) : null;
  const blocks = new Map<Block, number>();
  let nearestMiss: NearMiss | null = null;
  let checked = 0;
  for (const candidate of candidates) {
    if (spots.length >= query.count) break;
    checked++;
    const found: Miss[] = [];
    // Past the first miss a node is looked at further only while no spot and no near miss is known.
    const enough = () => found.length >= (spots.length > 0 || nearestMiss !== null ? 1 : ENOUGH_MISSES);
    const { hx, hy } = candidate;
    if (
      query.avoid.some(({ node, distance }) => hexDistanceBetween(node.hx, node.hy, hx, hy) <= distance) ||
      query.avoidPlaces?.some((place) => placeCovers(place, hx, hy))
    )
      found.push('avoided');
    const continent = lattice.continent(hx, hy);
    if (!enough() && query.continent !== null && continent !== query.continent) found.push('otherContinent');
    const { minBody } = query;
    if (!enough() && minBody !== undefined && minBody.bodyNodes(continent) < minBody.nodes)
      found.push('smallBody');
    if (!enough() && spots.some((spot) => hexDistanceBetween(spot.hx, spot.hy, hx, hy) < query.minSpacing))
      found.push('spacing');
    const among = query.among === undefined ? null : query.among.field.count(hx, hy);
    if (!enough() && query.among !== undefined && (among ?? 0) < query.among.min) found.push('sparse');
    let door: MapNode | null = null;
    let footprint: readonly MapNode[] = [];
    let block: NamedBlock | null = null;
    if (!enough()) {
      if (fitting.kind === 'building') {
        const fit = buildingFit(context, fitting, candidate, buildings ?? undefined);
        if (!fit.fits) {
          found.push(fit.miss);
          block = fit.block ?? null;
        } else {
          door = fit.footprint?.door ?? null;
          footprint = fit.footprint === null ? [candidate] : [...fit.footprint.kept, ...fit.footprint.walls];
        }
      } else {
        const miss = nodeMiss(context, fitting, candidate);
        if (miss !== null) found.push(miss);
        if (miss === 'blocked' && fitting.kind !== 'point' && found.length === 1)
          block = nodeBlock(context, fitting, candidate);
      }
    }
    if (!enough() && query.reach !== null && !query.reach.reaches(door ?? candidate))
      found.push('notReachable');
    const [first] = found;
    if (first === undefined) {
      const walk = query.reach?.walk(door ?? candidate) ?? null;
      spots.push({ ...candidate, walk, continent, door, among });
      for (const node of footprint) takenByBuildings.add(index(node));
      continue;
    }
    misses[first]++;
    if (first === 'blocked' && block !== null) blocks.set(block.block, (blocks.get(block.block) ?? 0) + 1);
    if (found.length === 1 && nearestMiss === null && spots.length === 0)
      nearestMiss = { ...candidate, miss: first };
  }
  return { spots, checked, misses, blocks, nearestMiss: spots.length > 0 ? null : nearestMiss };
}
