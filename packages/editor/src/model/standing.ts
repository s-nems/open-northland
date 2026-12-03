import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';

/** The kinds of unit that stand on land: a vehicle may be a ship. */
const ON_LAND: ReadonlySet<string> = new Set(['person', 'monster', 'animal', 'building', 'signpost']);

/** Whether `unit` needs land under it: a crew rides its vehicle, and a vehicle may be a ship. */
export function standsOnLand(unit: ScriptDocument['units'][number]): boolean {
  const aboard = unit.kind === 'person' && unit.crews !== undefined;
  return ON_LAND.has(unit.kind) && !aboard;
}

/** The cell that holds node `(hx, hy)` of a map `width` cells wide: an odd row's nodes sit half a
 *  cell on. */
export function cellOfNode(hx: number, hy: number, width: number): number {
  const row = Math.floor(hy / HALF_CELLS_PER_CELL);
  return row * width + Math.floor((hx - (row % HALF_CELLS_PER_CELL)) / HALF_CELLS_PER_CELL);
}
