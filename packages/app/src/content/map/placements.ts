import { PLACEMENT_STRIDE, type TerrainObjects } from '@open-northland/data';

/**
 * Visit each `[hx, hy, typeIndex]` placement in order, with its triplet `ordinal` (the placement index
 * `i / stride`, the parallel `levels` lane's key and the static→dynamic handover join key). Stops at the
 * first partial triple, so a truncated lane degrades instead of yielding `undefined` coordinates.
 */
export function forEachPlacement(
  placements: readonly number[],
  visit: (hx: number, hy: number, typeIndex: number, ordinal: number) => void,
): void {
  for (let i = 0; i + (PLACEMENT_STRIDE - 1) < placements.length; i += PLACEMENT_STRIDE) {
    const hx = placements[i];
    const hy = placements[i + 1];
    const typeIndex = placements[i + 2];
    if (hx === undefined || hy === undefined || typeIndex === undefined) break;
    visit(hx, hy, typeIndex, i / PLACEMENT_STRIDE);
  }
}

/**
 * {@link forEachPlacement} over the placements whose type name `pick` resolves, with what it resolved the
 * name to. Each of the object list's types is picked once, not once per placement: a large map places
 * hundreds of thousands of objects of a few hundred types.
 */
export function forEachPlacementOf<Picked>(
  objects: Pick<TerrainObjects, 'types' | 'placements'>,
  pick: (name: string) => Picked | undefined,
  visit: (picked: Picked, hx: number, hy: number, ordinal: number) => void,
): void {
  const pickedOf = objects.types.map(pick);
  const { placements } = objects;
  // The walk of forEachPlacement inlined: a call per placement, of a callback shared by every caller,
  // would cost more than the walk itself.
  for (let i = 0; i + (PLACEMENT_STRIDE - 1) < placements.length; i += PLACEMENT_STRIDE) {
    const hx = placements[i];
    const hy = placements[i + 1];
    const typeIndex = placements[i + 2];
    if (hx === undefined || hy === undefined || typeIndex === undefined) break;
    const picked = pickedOf[typeIndex];
    if (picked !== undefined) visit(picked, hx, hy, i / PLACEMENT_STRIDE);
  }
}

/** Lists made of an object list, kept with it: every world of an unchanged lowered map shares the list. */
export type PlacementLists<List> = WeakMap<
  Pick<TerrainObjects, 'types' | 'placements'>,
  { readonly ir: object; readonly byKey: Map<string, List> }
>;

/**
 * `make`'s list of `objects` read with `ir` and what `key` names, made once per object list: the editor
 * builds a world of one lowered map at every edit of its units. A list is shared, so its readers never
 * edit it, and an object list is never edited in place.
 */
export function placementListOnce<List>(
  lists: PlacementLists<List>,
  objects: Pick<TerrainObjects, 'types' | 'placements'>,
  ir: object,
  key: string,
  make: () => List,
): List {
  let held = lists.get(objects);
  if (held?.ir !== ir) {
    held = { ir, byKey: new Map() };
    lists.set(objects, held);
  }
  let list = held.byKey.get(key);
  if (list === undefined) {
    list = make();
    held.byKey.set(key, list);
  }
  return list;
}
