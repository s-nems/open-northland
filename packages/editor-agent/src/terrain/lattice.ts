import {
  type ChestTypeName,
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  HALF_CELLS_PER_CELL,
  nameOfChestType,
  type SubMapId,
} from '@open-northland/data';
import {
  cellOfNode,
  type EditorTerrain,
  IN_SET,
  type MapModel,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  NO_ROAD_KIND,
} from '@open-northland/editor/model';
import { continentLabels, groundLatticeOf, NO_CONTINENT } from '@open-northland/map-format';
import type { Call } from '../call/index.js';
import { type Continent, continentsOf } from '../reads/continents.js';
import type { MapMemory } from '../session/index.js';

/** A node's ground kind as the reads name it: land, water, or ground no settler walks and no ship sails. */
export type KindName = 'land' | 'water' | 'void';

const KIND_NAMES: Readonly<Record<number, KindName>> = {
  [GROUND_LAND]: 'land',
  [GROUND_WATER]: 'water',
  [GROUND_VOID]: 'void',
};

/** The landscape object at a node, by its anchor, with a closed chest's contents. */
export interface NodeObject {
  readonly name: string;
  readonly level: number;
  readonly owner: number | null;
  readonly chest: ChestTypeName | null;
}

/** The landscape object anchored at node `(hx, hy)` of `terrain`, read live; null where none is. */
export function objectAt(terrain: EditorTerrain, hx: number, hy: number): NodeObject | null {
  const { width, names, lanes } = terrain;
  const node = hy * width * HALF_CELLS_PER_CELL + hx;
  const type = lanes.objectType[node] ?? NO_OBJECT;
  if (type === NO_OBJECT) return null;
  const owner = lanes.objectOwner[node] ?? NO_OWNER;
  const chest = lanes.objectChest[node] ?? NO_CHEST;
  return {
    name: names.objects[type] ?? '',
    level: lanes.objectLevel[node] ?? 0,
    owner: owner === NO_OWNER ? null : owner,
    chest: chest === NO_CHEST ? null : (nameOfChestType(chest) ?? null),
  };
}

/**
 * A scope's terrain as the terrain reads take it: the node lattice's kinds and continents (the ids the
 * overview prints), each node's height, road and landscape object. The lanes are read live; the kinds
 * and continents are kept until the model records an edit of the terrain, since a stroke edits the lanes
 * in place.
 */
export interface ScopeLattice {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly kinds: Uint8Array;
  readonly labels: Uint32Array;
  onMap(hx: number, hy: number): boolean;
  kind(hx: number, hy: number): KindName;
  /** The continent label, {@link NO_CONTINENT} for void and regions too small to be one. */
  continent(hx: number, hy: number): number;
  /** The height of the cell corner the node belongs to. */
  height(hx: number, hy: number): number;
  /** The material of that corner. */
  material(hx: number, hy: number): string;
  /** The road's kind on a road node, `stone` for the game's own road; null off the road. */
  road(hx: number, hy: number): string | null;
  object(hx: number, hy: number): NodeObject | null;
  /** Every continent and water body by its label, the ids the overview prints; read once per terrain
   *  edit, on first asking. */
  bodies(): ReadonlyMap<number, Continent>;
}

/** The road kind a road node without one has: the game's own stone road. */
export const STONE_ROAD = 'stone';

/** The kinds and continents of a scope's terrain, and the model's generation they were read at. */
interface KeptKinds {
  readonly terrain: EditorTerrain;
  readonly generation: number;
  readonly kinds: Uint8Array;
  readonly labels: Uint32Array;
  /** The continents of `labels`, once asked. */
  bodies: ReadonlyMap<number, Continent> | null;
}

const KEPT_KINDS: MapMemory<Map<SubMapId | null, KeptKinds>> = { make: () => new Map() };

/** Whether `model` records no edit of `scope`'s terrain after `generation`. */
const terrainSince = (model: MapModel, scope: SubMapId | null, generation: number): boolean =>
  model.generation === generation ||
  !model.edited(generation).some((edited) => edited.subMap === scope && edited.document === 'terrain');

/** The lattice of `call`'s scope, its kinds and continents read once per edit of the terrain. */
export function scopeLattice(call: Call, terrain: EditorTerrain): ScopeLattice {
  const { model } = call.map;
  const kept = call.session.kept(KEPT_KINDS);
  const before = kept.get(call.scope);
  if (
    before !== undefined &&
    before.terrain === terrain &&
    terrainSince(model, call.scope, before.generation)
  )
    return latticeOf(terrain, before);
  const { width, height, names, lanes } = terrain;
  const ground = { names: names.patterns, a: lanes.groundA, b: lanes.groundB };
  const { kinds } = groundLatticeOf(width, height, ground, call.ports.content.ground);
  const labels = continentLabels(kinds, width * HALF_CELLS_PER_CELL, height * HALF_CELLS_PER_CELL);
  const read: KeptKinds = { terrain, generation: model.generation, kinds, labels, bodies: null };
  kept.set(call.scope, read);
  return latticeOf(terrain, read);
}

function latticeOf(terrain: EditorTerrain, read: KeptKinds): ScopeLattice {
  const { kinds, labels } = read;
  const { width, height, names, lanes } = terrain;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  const at = (hx: number, hy: number) => hy * nodeWidth + hx;
  const cell = (hx: number, hy: number) => cellOfNode(hx, hy, width);
  return {
    nodeWidth,
    nodeHeight,
    kinds,
    labels,
    onMap: (hx, hy) => hx >= 0 && hy >= 0 && hx < nodeWidth && hy < nodeHeight,
    kind: (hx, hy) => KIND_NAMES[kinds[at(hx, hy)] ?? GROUND_VOID] ?? 'void',
    continent: (hx, hy) => labels[at(hx, hy)] ?? NO_CONTINENT,
    height: (hx, hy) => lanes.elevation[cell(hx, hy)] ?? 0,
    material: (hx, hy) => names.materials[lanes.materials[cell(hx, hy)] ?? 0] ?? '',
    road(hx, hy) {
      const node = at(hx, hy);
      if (lanes.roads[node] !== IN_SET) return null;
      const kind = lanes.roadKind[node] ?? NO_ROAD_KIND;
      return kind === NO_ROAD_KIND ? STONE_ROAD : (names.roadKinds[kind] ?? STONE_ROAD);
    },
    object: (hx, hy) => objectAt(terrain, hx, hy),
    bodies() {
      read.bodies ??= new Map(
        continentsOf(kinds, labels, nodeWidth, nodeHeight).map((body) => [body.label, body]),
      );
      return read.bodies;
    },
  };
}
