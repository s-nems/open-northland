import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type EditorTerrain, NO_OBJECT } from '../../model/index.js';
import { START_SURROUNDINGS_HEXES } from '../kits.js';
import { nodesWithin, type StartNode } from '../placing.js';
import type { Start } from '../start-units.js';

/** How far round its headquarters „Porównanie startów” measures a start, in hexes: the start's
 *  surroundings, which „Okolice startów” rings. An editor design value. */
export const COMPARISON_RADIUS_HEXES = START_SURROUNDINGS_HEXES;

/** The nodes of the half-cell lattice one cell covers. */
const NODES_PER_CELL = HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL;

/** What a start holds: its people, its buildings, the headquarters among them, and the goods their
 *  stock holds. */
export interface StartContents {
  readonly people: number;
  readonly buildings: number;
  readonly goods: number;
}

/** What `start` holds, as its detail lists it. */
export function startContents(start: Start): StartContents {
  let people = 0;
  let buildings = 0;
  let goods = 0;
  for (const unit of start.units) {
    if (unit.kind === 'person') people++;
    if (unit.kind !== 'building') continue;
    buildings++;
    for (const row of unit.stock ?? []) goods += row.count;
  }
  return { people, buildings, goods };
}

/** What a landscape object is to the comparison: a tree, or so many units of stone or of a deposit's
 *  good. */
export type MeasuredObject =
  | { readonly column: 'trees' }
  | { readonly column: 'stone'; readonly units: number }
  | { readonly column: 'deposits'; readonly good: string; readonly units: number };

/** What the landscape object named `name` at `level` is to the comparison; undefined for one it leaves
 *  out. */
export type ObjectMeasure = (name: string, level: number) => MeasuredObject | undefined;

/** What lies within {@link COMPARISON_RADIUS_HEXES} of a start. */
export interface Surroundings {
  /** The ground a building's walls may stand on, in cells. */
  readonly room: number;
  readonly trees: number;
  readonly stone: number;
  /** The units of every deposit, and of each deposit's good apart. */
  readonly deposits: number;
  readonly depositGoods: ReadonlyMap<string, number>;
  /** The fish of the shoals. */
  readonly fish: number;
}

/**
 * What lies within {@link COMPARISON_RADIUS_HEXES} of `centre` on `terrain`: the nodes where `builds`
 * lets a building's walls stand, counted as cells, the trees, the stone and the deposits `measure` makes
 * of its landscape objects, and the fish of its shoals. Its cost is the surroundings, never the map.
 */
export function surroundingsOf(
  terrain: EditorTerrain,
  centre: StartNode,
  builds: (node: number) => boolean,
  measure: ObjectMeasure,
): Surroundings {
  const width = terrain.width * HALF_CELLS_PER_CELL;
  const within = nodesWithin(centre, COMPARISON_RADIUS_HEXES, width, terrain.height * HALF_CELLS_PER_CELL);
  const { objectType, objectLevel } = terrain.lanes;
  let buildable = 0;
  let trees = 0;
  let stone = 0;
  let deposits = 0;
  const depositGoods = new Map<string, number>();
  for (const node of within) {
    if (builds(node)) buildable++;
    const type = objectType[node] ?? NO_OBJECT;
    if (type === NO_OBJECT) continue;
    const measured = measure(terrain.names.objects[type] ?? '', objectLevel[node] ?? 0);
    if (measured === undefined) continue;
    if (measured.column === 'trees') trees++;
    else if (measured.column === 'stone') stone += measured.units;
    else {
      deposits += measured.units;
      depositGoods.set(measured.good, (depositGoods.get(measured.good) ?? 0) + measured.units);
    }
  }
  let fish = 0;
  for (const shoal of terrain.fish) if (within.has(shoal.hy * width + shoal.hx)) fish += shoal.count;
  return { room: Math.floor(buildable / NODES_PER_CELL), trees, stone, deposits, depositGoods, fish };
}
