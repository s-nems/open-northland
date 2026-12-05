import type { SubMapId } from '@open-northland/data';
import {
  GROUND_LAND,
  HALF_CELLS_PER_CELL,
  HEX_EDGE,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type NodeBox,
} from '@open-northland/data';
import type { History } from '../history/index.js';
import {
  type CatalogueText,
  IN_SET,
  type MapModel,
  NO_ROAD_KIND,
  OUT_OF_SET,
  scopeOf,
} from '../model/index.js';
import { beginStroke, type Stroke } from './brush-stroke.js';
import { groundKindsIn } from './ground-kinds.js';
import type { GroundRules } from './ground-rules.js';
import { terrainUpkeep } from './terrain-upkeep.js';

/** The road's width in nodes. Editor design values. */
export const ROAD_WIDTH = { least: 1, most: 3, initial: 1 } as const;

/** „Droga” lays the road, „Usuń drogę” lifts it. */
export type RoadMode = 'lay' | 'remove';

/**
 * The neighbours of the centre node a road of each width covers, by `HEX_EDGE`: width 1 the centre
 * alone, width 2 the triangle of the centre and its east and south-east neighbours, so a drag leaves
 * a band two nodes across whichever way it goes, and width 3 the centre's six neighbours. Editor
 * design values.
 */
const ROAD_REACH: Readonly<Record<number, readonly number[]>> = {
  1: [],
  2: [HEX_EDGE.EAST, HEX_EDGE.SOUTH_EAST],
  3: [
    HEX_EDGE.EAST,
    HEX_EDGE.SOUTH_EAST,
    HEX_EDGE.SOUTH_WEST,
    HEX_EDGE.WEST,
    HEX_EDGE.NORTH_WEST,
    HEX_EDGE.NORTH_EAST,
  ],
};

/** The nodes one stamp of the road covers on a map, the centre's first. */
interface RoadStamp {
  /** The covered nodes as indexes into the node lanes. */
  readonly nodes: Uint32Array;
  readonly box: NodeBox;
}

/** A road width laid out over the nodes of a map. */
interface RoadFootprint {
  /** The stamp centred on the node `(hx, hy)`, less the nodes off the map; a centre off the map is
   *  refused. Its array is written again by the next stamp. */
  stamp(hx: number, hy: number): RoadStamp;
}

/** A road `width` nodes wide over a map of `width x height` cells. */
export function roadFootprint(width: number, mapWidth: number, mapHeight: number): RoadFootprint {
  const reach = ROAD_REACH[width];
  if (reach === undefined) throw new RangeError(`road footprint: no road width ${width}`);
  const nodeWidth = mapWidth * HALF_CELLS_PER_CELL;
  const nodeHeight = mapHeight * HALF_CELLS_PER_CELL;
  const nodes = new Uint32Array(reach.length + 1);
  return {
    stamp(hx, hy) {
      // An index off the map would wrap to the opposite edge.
      if (hx < 0 || hy < 0 || hx >= nodeWidth || hy >= nodeHeight)
        throw new RangeError(`road footprint: node (${hx}, ${hy}) lies off the map`);
      nodes[0] = hy * nodeWidth + hx;
      let count = 1;
      const box = { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy };
      for (const edge of reach) {
        const x = hexEdgeNeighbourX(hx, hy, edge);
        const y = hexEdgeNeighbourY(hy, edge);
        if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
        nodes[count++] = y * nodeWidth + x;
        box.minHx = Math.min(box.minHx, x);
        box.maxHx = Math.max(box.maxHx, x);
        box.minHy = Math.min(box.minHy, y);
        box.maxHy = Math.max(box.maxHy, y);
      }
      return { nodes: nodes.subarray(0, count), box };
    },
  };
}

export interface RoadStroke extends Stroke<RoadStamp> {
  /** How many covered nodes laying left without the road for not being land. */
  readonly skipped: number;
  /** The nodes the stroke laid the road on. */
  readonly laid: readonly number[];
}

/**
 * Begins a stroke of „Droga” on the main map or sub-map `subMap` of `model`, as the step `name` of `history`:
 * one terrain edit of the road's nodes. Laying takes only the nodes of the land kind the ground lattice
 * gives, so water and void get no road, and gives every covered road node the road kind `kind` (null for
 * the game's own stone road); lifting takes the road and its kind off every covered node. A roughness
 * exception on a node it changed leaves the lane where the rule then gives its value.
 */
export function beginRoadStroke(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  mode: RoadMode,
  name: CatalogueText,
  kind: string | null,
): RoadStroke {
  const { terrain } = scopeOf(model, subMap);
  const { lanes } = terrain;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const to = mode === 'lay' ? IN_SET : OUT_OF_SET;
  let skipped = 0;
  const laid: number[] = [];
  const stroke = beginStroke<RoadStamp>(model, history, subMap, { name, stage: 'terrain' }, (open) => {
    // A road stroke covers no vertex, so the hand-picked cells are not its to free.
    const upkeep = terrainUpkeep(terrain, open, rules, { protectHandPicked: true });
    const changed: number[] = [];
    // The kind's place in the road kind dictionary, taken when the stroke first lays it.
    let kindIndex: number | null = mode === 'remove' || kind === null ? NO_ROAD_KIND : null;
    const toKind = (): number => {
      kindIndex ??= open.nameIndex('roadKinds', kind ?? '');
      return kindIndex;
    };
    return {
      upkeep,
      write({ nodes, box }) {
        const kinds = mode === 'lay' ? groundKindsIn(terrain, rules.grounds, box) : null;
        changed.length = 0;
        for (const node of nodes) {
          if (lanes.roads[node] === to) {
            if (to === IN_SET && lanes.roadKind[node] !== toKind()) open.set('roadKind', node, toKind());
            continue;
          }
          const hx = node % nodeWidth;
          if (kinds !== null && kinds.kindAt(hx, (node - hx) / nodeWidth) !== GROUND_LAND) {
            skipped++;
            continue;
          }
          open.set('roads', node, to);
          if (lanes.roadKind[node] !== toKind()) open.set('roadKind', node, toKind());
          changed.push(node);
          if (to === IN_SET) laid.push(node);
        }
        upkeep.roadsChanged(changed);
      },
    };
  });
  return {
    ...stroke,
    get skipped() {
      return skipped;
    },
    laid,
  };
}
