import { GROUND_WATER, HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  type GroundTable,
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
  type Seat,
  type SubMapId,
} from '@open-northland/data/map-format';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render/data';
import { commitDocumentEdit, type History } from '../history/index.js';
import { type EditorTerrain, type EditStep, freeId, type MapModel, scopeOf } from '../model/index.js';
import { groundKindAt, type LatticeNode, nodeIndex, onLattice } from './nodes.js';

type Unit = ScriptDocument['units'][number];
type AnimalUnit = Extract<Unit, { readonly kind: 'animal' }>;

/** „Ile zwierząt w stadzie”: 1 to 20 animals, 4 unless the author picks another.
 *  Editor design values. */
export const HERD_SIZE = { least: 1, most: 20, initial: 4 } as const;

/** A cell's width on the screen, in px. */
const CELL_PX = halfCellToScreenX(HALF_CELLS_PER_CELL, 0);
/** A herd's animals stand at least a cell's width apart, so each one shows, and no farther than six
 *  cells' width from the node clicked. Editor design values. */
const HERD_GAP_PX = CELL_PX;
const HERD_REACH_CELLS = 6;
const HERD_REACH_PX = HERD_REACH_CELLS * CELL_PX;
/** Node rows a vertical px spans. */
const ROW_PX = halfCellToScreenY(1);

/** Whether an animal may stand on node `(hx, hy)`: a settler can walk it in the world the view shows. */
export type AnimalStands = (hx: number, hy: number) => boolean;

/**
 * Why a herd is not placed: its node lies off the map, it is water, it is another node no animal can walk,
 * the herd's size is one the editor does not offer, no node round it is free, the units' ids ran out, or
 * the script holds as many units as the format takes.
 */
export type HerdRefusal = 'outsideMap' | 'water' | 'noWay' | 'count' | 'noRoom' | 'noFreeId' | 'unitsFull';

/** Why a herd of `count` would not be placed round `at`, or null where it is; `grounds` tells water.
 *  Its cost is one node. */
export function herdRefusal(
  terrain: EditorTerrain,
  grounds: GroundTable,
  at: LatticeNode,
  count: number,
  stands: AnimalStands,
): HerdRefusal | null {
  if (!onLattice(terrain, at.hx, at.hy)) return 'outsideMap';
  if (!Number.isInteger(count) || count < HERD_SIZE.least || count > HERD_SIZE.most) return 'count';
  if (stands(at.hx, at.hy)) return null;
  return groundKindAt(terrain, grounds, at.hx, at.hy) === GROUND_WATER ? 'water' : 'noWay';
}

/** The nodes of `terrain` the units of `units` stand on, as indexes into its node lanes. */
export function unitNodes(terrain: EditorTerrain, units: readonly Unit[]): ReadonlySet<number> {
  const nodes = new Set<number>();
  for (const { hx, hy } of units) if (onLattice(terrain, hx, hy)) nodes.add(nodeIndex(terrain, hx, hy));
  return nodes;
}

/**
 * The nodes a herd of up to `count` animals takes round `at`, nearest first: nodes an animal can walk
 * that no unit stands on (`taken`, from {@link unitNodes}), each at least a cell's width from the others,
 * within six cells' width of `at`. Fewer than `count` where the ground round `at` holds no more. Its
 * cost is the nodes within that reach.
 */
export function herdNodes(
  terrain: EditorTerrain,
  taken: ReadonlySet<number>,
  at: LatticeNode,
  count: number,
  stands: AnimalStands,
): LatticeNode[] {
  const reachX = Math.ceil(HERD_REACH_PX / halfCellToScreenX(1, 0));
  const reachY = Math.ceil(HERD_REACH_PX / ROW_PX);
  const x0 = halfCellToScreenX(at.hx, at.hy);
  const y0 = halfCellToScreenY(at.hy);
  const near: { readonly node: LatticeNode; readonly x: number; readonly y: number; readonly far: number }[] =
    [];
  for (let hy = at.hy - reachY; hy <= at.hy + reachY; hy++) {
    for (let hx = at.hx - reachX; hx <= at.hx + reachX; hx++) {
      if (!onLattice(terrain, hx, hy)) continue;
      const x = halfCellToScreenX(hx, hy);
      const y = halfCellToScreenY(hy);
      const far = (x - x0) ** 2 + (y - y0) ** 2;
      if (far <= HERD_REACH_PX ** 2) near.push({ node: { hx, hy }, x, y, far });
    }
  }
  near.sort((a, b) => a.far - b.far || a.node.hy - b.node.hy || a.node.hx - b.node.hx);
  const herd: (typeof near)[number][] = [];
  for (const spot of near) {
    if (herd.length >= count) break;
    const { hx, hy } = spot.node;
    if (taken.has(nodeIndex(terrain, hx, hy)) || !stands(hx, hy)) continue;
    if (herd.some((other) => (other.x - spot.x) ** 2 + (other.y - spot.y) ** 2 < HERD_GAP_PX ** 2)) continue;
    herd.push(spot);
  }
  return herd.map((spot) => spot.node);
}

/** One animal to place: its species, its node and the player it belongs to, wild where absent. */
export interface PlacedAnimal extends LatticeNode {
  readonly species: string;
  readonly seat?: Seat | undefined;
}

/**
 * Place each of `animals` on the main map or sub-map `subMap` as a unit of its own with a new id, all
 * as one undo step named by `step`; or say why none is placed. The step's change is recorded in
 * `history`.
 */
export function placeAnimals(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  animals: readonly PlacedAnimal[],
  step: EditStep,
): HerdRefusal | null {
  const { terrain, script } = scopeOf(model, subMap);
  if (animals.length === 0) return 'noRoom';
  if (animals.some(({ hx, hy }) => !onLattice(terrain, hx, hy))) return 'outsideMap';
  if (script.units.length + animals.length > MAX_LONG_LIST_ENTRIES) return 'unitsFull';
  const units: AnimalUnit[] = [];
  let id = freeId(
    'u',
    script.units.map((unit) => unit.id),
  );
  for (const { species, hx, hy, seat } of animals) {
    if (id === null) return 'noFreeId';
    units.push({ id, kind: 'animal', hx, hy, seat: seat ?? 'wild', species });
    id = freeId('u', [id]);
  }
  commitDocumentEdit(model, history, {
    stage: step.stage,
    subMap,
    step: step.name,
    swaps: [
      {
        document: 'script',
        subMap,
        base: script,
        next: { ...script, units: [...script.units, ...units] },
        parts: ['units'],
      },
    ],
  });
  return null;
}
