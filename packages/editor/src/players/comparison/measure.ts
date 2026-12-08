import { HALF_CELLS_PER_CELL, type MapNode, type Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { type EditorTerrain, IN_SET, NO_OBJECT } from '../../model/index.js';
import { isFigure } from '../../objects/played.js';
import { START_SURROUNDINGS_HEXES } from '../kits.js';
import { nodesWithin } from '../placing.js';

type Unit = ScriptDocument['units'][number];

/** How far round its headquarters „Porównanie startów” measures a start until the author changes it,
 *  in hexes: the start's surroundings, which „Okolice startów” rings. An editor design value. */
export const COMPARISON_RADIUS_HEXES = START_SURROUNDINGS_HEXES;
/** The radii the author may measure with, in hexes, and the step between them. Editor design values. */
export const COMPARISON_RADIUS_RANGE = { min: 10, max: 100, step: 5 } as const;

/** The nodes of the half-cell lattice one cell covers. */
const NODES_PER_CELL = HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL;

/** What a seat starts with: every person and building it has on the map, the headquarters among them,
 *  and the goods in its start's stock. */
export interface StartContents {
  readonly people: number;
  readonly buildings: number;
  readonly goods: number;
}

/** How many people and buildings each seat has on the map, by seat. One pass over the units. */
export function seatCounts(
  units: readonly Unit[],
): ReadonlyMap<Seat, { readonly people: number; readonly buildings: number }> {
  const counts = new Map<Seat, { people: number; buildings: number }>();
  for (const unit of units) {
    if (!isFigure(unit) && unit.kind !== 'building') continue;
    const held = counts.get(unit.seat) ?? { people: 0, buildings: 0 };
    if (unit.kind === 'building') held.buildings++;
    else held.people++;
    counts.set(unit.seat, held);
  }
  return counts;
}

/** The goods in the stock of `units`, their buildings' and vehicles'. */
export function goodsIn(units: readonly Unit[]): number {
  let goods = 0;
  for (const unit of units) {
    if (unit.kind === 'building' || unit.kind === 'vehicle')
      for (const row of unit.stock ?? []) goods += row.amount;
  }
  return goods;
}

/** What a landscape object is to the comparison: a tree, or so many units of stone or of a deposit's
 *  good. */
export type MeasuredObject =
  | { readonly column: 'trees' }
  | { readonly column: 'stone'; readonly units: number }
  | { readonly column: 'deposits'; readonly good: string; readonly units: number };

/** What the landscape object named `name` at `level` (and whether it is infinite) is to the comparison;
 *  undefined for one it leaves out. */
export type ObjectMeasure = (name: string, level: number, infinite: boolean) => MeasuredObject | undefined;

/** What lies within the comparison's radius of a start. */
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
 * What lies within `radius` hexes of `centre` on `terrain`: the nodes where `builds`
 * lets a building's walls stand, counted as cells, the trees, the stone and the deposits `measure` makes
 * of its landscape objects, and the fish of its shoals. Its cost is the surroundings, never the map.
 */
export function surroundingsOf(
  terrain: EditorTerrain,
  centre: MapNode,
  builds: (node: number) => boolean,
  measure: ObjectMeasure,
  radius: number,
): Surroundings {
  const width = terrain.width * HALF_CELLS_PER_CELL;
  const within = nodesWithin(centre, radius, width, terrain.height * HALF_CELLS_PER_CELL);
  const { objectType, objectLevel, objectInfinite } = terrain.lanes;
  let buildable = 0;
  let trees = 0;
  let stone = 0;
  let deposits = 0;
  const depositGoods = new Map<string, number>();
  for (const node of within) {
    if (builds(node)) buildable++;
    const type = objectType[node] ?? NO_OBJECT;
    if (type === NO_OBJECT) continue;
    const measured = measure(
      terrain.names.objects[type] ?? '',
      objectLevel[node] ?? 0,
      objectInfinite[node] === IN_SET,
    );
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
