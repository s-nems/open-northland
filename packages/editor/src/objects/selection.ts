import {
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type MapNode,
  NEUTRAL_TINT,
} from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import {
  IN_SET,
  type MapScopeModel,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  placedNode,
  type RegionPlace,
  stepsOfNode,
  type TerrainLanes,
} from '../model/index.js';
import { shownUnits } from './census.js';
import type { LandscapeKind } from './landscape.js';
import { nodeIndex, onLattice } from './nodes.js';
import { namedPeople } from './person-name.js';

type Unit = ScriptDocument['units'][number];
type Family = ScriptDocument['families'][number];

/** A node is two half-node steps across (model/region.ts). */
const STEPS_PER_NODE = 2;

/** The most things a selection holds and a copy takes, so that what is done with them all at once, a
 *  move, a copy or a paste, keeps to the time of a large brush stroke. */
export const MOST_SELECTED = 100_000;

/** Objects of a scope a selection holds: landscape objects and shoals by the node they stand on, as an
 *  index into the node lanes, and units by id. */
export interface ObjectSet {
  readonly nodes: ReadonlySet<number>;
  readonly shoals: ReadonlySet<number>;
  readonly units: ReadonlySet<UnitId>;
}

export const NO_OBJECTS: ObjectSet = { nodes: new Set(), shoals: new Set(), units: new Set() };

/** How many things `set` holds: each landscape object, each node of shoals and each unit. */
export const setSize = (set: ObjectSet): number => set.nodes.size + set.shoals.size + set.units.size;

/** The place on the lattice's half-node steps of node `(hx, hy)`: `u = 2 hx + (hy & 1)` across and
 *  `v = hy` down, as a region measures (model/region.ts), so a shift by whole steps keeps a set's
 *  shape. */
export function placeOfNode(hx: number, hy: number): RegionPlace {
  const [u, v] = stepsOfNode({ u: 0, v: 0 }, hx, hy);
  return { u, v };
}

/** Node `(hx, hy)` shifted by `by` steps; `by` keeps nodes on nodes when its `du` and `dv` are both even
 *  or both odd, as a shift between two nodes is. */
export function shiftedNode(hx: number, hy: number, by: StepShift): MapNode {
  const { u, v } = placeOfNode(hx, hy);
  return placedNode({ u, v }, by.du, by.dv);
}

/** A shift on the lattice's half-node steps. */
export interface StepShift {
  readonly du: number;
  readonly dv: number;
}

/** The shift that takes node `from` to node `to`. */
export function shiftBetween(from: MapNode, to: MapNode): StepShift {
  const a = placeOfNode(from.hx, from.hy);
  const b = placeOfNode(to.hx, to.hy);
  return { du: b.u - a.u, dv: b.v - a.v };
}

/**
 * `set` as `scope` holds it now: the nodes that still hold an object and those that still hold a shoal,
 * and the units the map holds whose seat the view shows. `set` itself where all of it stands. Its cost is
 * the set, the shoals and a pass over the units.
 */
export function heldObjects(scope: MapScopeModel, set: ObjectSet): ObjectSet {
  const { terrain, script } = scope;
  const nodes = new Set(
    [...set.nodes].filter((node) => (terrain.lanes.objectType[node] ?? NO_OBJECT) !== NO_OBJECT),
  );
  const shoalNodes = new Set(
    terrain.fish.flatMap(({ hx, hy }) => (onLattice(terrain, hx, hy) ? [nodeIndex(terrain, hx, hy)] : [])),
  );
  const shoals = new Set([...set.shoals].filter((node) => shoalNodes.has(node)));
  const shown = shownUnits(script);
  const units = new Set(
    set.units.size === 0
      ? []
      : script.units.flatMap((unit) => (set.units.has(unit.id) && shown(unit) ? [unit.id] : [])),
  );
  const same =
    nodes.size === set.nodes.size && shoals.size === set.shoals.size && units.size === set.units.size;
  return same ? set : { nodes, shoals, units };
}

/**
 * The run of wall the wall or gate on `node` stands in, as a selection: that node and each node joined to
 * it through neighbouring nodes that hold a wall or gate, a kind `kinds` lets have an owner, of the same
 * owner. Nothing where `node` holds no wall or gate. Its cost is the run.
 */
export function wallRun(
  scope: MapScopeModel,
  node: number,
  kinds: ReadonlyMap<string, LandscapeKind>,
): ObjectSet {
  const { terrain } = scope;
  const { objectType, objectOwner } = terrain.lanes;
  const width = terrain.width * HALF_CELLS_PER_CELL;
  const height = terrain.height * HALF_CELLS_PER_CELL;
  const wallAt = (at: number): boolean =>
    kinds.get(terrain.names.objects[objectType[at] ?? NO_OBJECT] ?? '')?.ownable === true;
  if (!wallAt(node)) return NO_OBJECTS;
  const owner = objectOwner[node] ?? NO_OWNER;
  const nodes = new Set([node]);
  const open = [node];
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    const hx = at % width;
    const hy = (at - hx) / width;
    for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
      const x = hexEdgeNeighbourX(hx, hy, edge);
      const y = hexEdgeNeighbourY(hy, edge);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const next = y * width + x;
      if (nodes.has(next) || !wallAt(next) || (objectOwner[next] ?? NO_OWNER) !== owner) continue;
      nodes.add(next);
      open.push(next);
    }
  }
  return { nodes, shoals: new Set(), units: new Set() };
}

/** A landscape object of a copy: its kind by name, its level, its owning seat, a chest's contents
 *  (`objectChest`) and its tint (`objectTint`), null for none. */
export interface CopiedLandscape {
  readonly name: string;
  readonly level: number;
  readonly owner: number | null;
  readonly chest: number | null;
  readonly tint: number | null;
  readonly infinite?: boolean;
}

/** The fields of the landscape object of kind `name` on `node` of `lanes`. */
export function copiedLandscape(lanes: TerrainLanes, name: string, node: number): CopiedLandscape {
  const owner = lanes.objectOwner[node] ?? NO_OWNER;
  const chest = lanes.objectChest[node] ?? NO_CHEST;
  const tint = lanes.objectTint[node] ?? NEUTRAL_TINT;
  const infinite = lanes.objectInfinite[node] === IN_SET;
  return {
    name,
    level: lanes.objectLevel[node] ?? 0,
    owner: owner === NO_OWNER ? null : owner,
    chest: chest === NO_CHEST ? null : chest,
    tint: tint === NEUTRAL_TINT ? null : tint,
    ...(infinite ? { infinite: true } : {}),
  };
}

/** A thing of a copy at its shift from the copy's anchor. */
type Copied<Thing> = StepShift & { readonly thing: Thing };

/**
 * Objects copied off the map, independent of it, each at its shift from the anchor node a paste puts
 * where it is clicked: landscape objects, shoals by their fish, and units as the map held them, with the
 * family links between two of them and how many tied one to a unit left behind.
 */
export interface CopiedObjects {
  readonly landscape: readonly Copied<CopiedLandscape>[];
  readonly shoals: readonly Copied<number>[];
  readonly units: readonly Copied<Unit>[];
  readonly families: readonly Family[];
  readonly outsideFamilies: number;
  /** The copied people the game names, whom a pasted copy leaves without the name. */
  readonly named: ReadonlySet<UnitId>;
  /** The shifts the copy's things reach from the anchor, least and most, which a paste keeps on the map. */
  readonly reach: {
    readonly minU: number;
    readonly maxU: number;
    readonly minV: number;
    readonly maxV: number;
  };
}

/** How many things `copied` holds. */
export const copiedCount = (copied: CopiedObjects): number =>
  copied.landscape.length + copied.shoals.length + copied.units.length;

/**
 * What `set` holds on `scope` as a copy, its anchor the node nearest the middle of the box its things
 * take; `nothing` for an empty set and `tooMany` for one of more than {@link MOST_SELECTED} things. Units
 * keep every field the format stores. Its cost is the set, the shoals and a pass over the units and the
 * family links.
 */
export function copyObjects(scope: MapScopeModel, set: ObjectSet): CopiedObjects | 'nothing' | 'tooMany' {
  if (setSize(set) > MOST_SELECTED) return 'tooMany';
  const { terrain, script } = scope;
  const { lanes, names } = terrain;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeOf = (node: number): MapNode => ({ hx: node % nodeWidth, hy: Math.floor(node / nodeWidth) });
  const landscape: { readonly at: MapNode; readonly thing: CopiedLandscape }[] = [];
  for (const node of set.nodes) {
    const type = lanes.objectType[node] ?? NO_OBJECT;
    const name = type === NO_OBJECT ? undefined : names.objects[type];
    if (name === undefined) continue;
    landscape.push({ at: nodeOf(node), thing: copiedLandscape(lanes, name, node) });
  }
  const shoals = terrain.fish.flatMap((shoal) =>
    onLattice(terrain, shoal.hx, shoal.hy) && set.shoals.has(nodeIndex(terrain, shoal.hx, shoal.hy))
      ? [{ at: { hx: shoal.hx, hy: shoal.hy }, thing: shoal.count }]
      : [],
  );
  const units = script.units.flatMap((unit) => (set.units.has(unit.id) ? [{ at: unit, thing: unit }] : []));
  let box: { minU: number; maxU: number; minV: number; maxV: number } | null = null;
  for (const things of [landscape, shoals, units])
    for (const { at } of things) {
      const place = placeOfNode(at.hx, at.hy);
      if (box === null) box = { minU: place.u, maxU: place.u, minV: place.v, maxV: place.v };
      box.minU = Math.min(box.minU, place.u);
      box.maxU = Math.max(box.maxU, place.u);
      box.minV = Math.min(box.minV, place.v);
      box.maxV = Math.max(box.maxV, place.v);
    }
  if (box === null) return 'nothing';
  const v = Math.round((box.minV + box.maxV) / 2);
  // A node's steps across are even on an even row and odd on an odd one.
  const middle = (box.minU + box.maxU) / 2;
  const u = STEPS_PER_NODE * Math.round((middle - (v & 1)) / STEPS_PER_NODE) + (v & 1);
  const shift = <Thing>({ at, thing }: { readonly at: MapNode; readonly thing: Thing }): Copied<Thing> => {
    const place = placeOfNode(at.hx, at.hy);
    return { du: place.u - u, dv: place.v - v, thing };
  };
  const copiedUnits = new Set<string>(units.map(({ thing }) => thing.id));
  const holds = (link: Family): readonly [boolean, boolean] =>
    link.kind === 'couple'
      ? [copiedUnits.has(link.woman), copiedUnits.has(link.man)]
      : [copiedUnits.has(link.child), copiedUnits.has(link.mother)];
  const families = script.families.filter((link) => holds(link).every(Boolean));
  const outsideFamilies = script.families.filter((link) => {
    const [a, b] = holds(link);
    return a !== b;
  }).length;
  return {
    landscape: landscape.map(shift),
    shoals: shoals.map(shift),
    units: units.map(shift),
    families,
    outsideFamilies,
    named: new Set([...namedPeople(script)].filter((id) => copiedUnits.has(id))),
    reach: { minU: box.minU - u, maxU: box.maxU - u, minV: box.minV - v, maxV: box.maxV - v },
  };
}

/** Whether every thing of `copied` lands on the lattice of a scope `width` by `height` cells when its
 *  anchor lands on node `at`. Its cost is constant. */
export function copyFits(copied: CopiedObjects, at: MapNode, width: number, height: number): boolean {
  const { u, v } = placeOfNode(at.hx, at.hy);
  const { minU, maxU, minV, maxV } = copied.reach;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  // A node of an even row lies on even steps across, of an odd row on odd ones, the last one step past
  // the even row's last.
  return (
    v + minV >= 0 &&
    v + maxV < height * HALF_CELLS_PER_CELL &&
    u + minU >= 0 &&
    u + maxU <= STEPS_PER_NODE * (nodeWidth - 1) + 1
  );
}
