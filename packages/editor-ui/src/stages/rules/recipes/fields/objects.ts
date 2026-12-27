import { hexDistanceBetween, type MapNode } from '@open-northland/data';
import { type EditorTerrain, NO_OBJECT } from '@open-northland/editor/model';
import { nodeIndex, onLattice } from '@open-northland/editor/objects';

/** A click on the map finds an object anchored this many hexes from it at most, as a click on a group's
 *  member does. An editor design value. */
const OBJECT_REACH = 2;

/** The landscape object standing on node `(hx, hy)`; null where none stands, as off the map. */
export function objectAt(terrain: EditorTerrain, hx: number, hy: number): string | null {
  if (!onLattice(terrain, hx, hy)) return null;
  const type = terrain.lanes.objectType[nodeIndex(terrain, hx, hy)] ?? NO_OBJECT;
  return type === NO_OBJECT ? null : (terrain.names.objects[type] ?? null);
}

/** The node nearest `at` with an object `takes` takes, within {@link OBJECT_REACH} hexes; null where
 *  none stands. */
export function nearestObject(
  terrain: EditorTerrain,
  at: MapNode,
  takes: (name: string) => boolean,
): MapNode | null {
  let best: { readonly at: MapNode; readonly distance: number } | null = null;
  for (let hy = at.hy - OBJECT_REACH; hy <= at.hy + OBJECT_REACH; hy++) {
    for (let hx = at.hx - OBJECT_REACH; hx <= at.hx + OBJECT_REACH; hx++) {
      const distance = hexDistanceBetween(hx, hy, at.hx, at.hy);
      if (distance > OBJECT_REACH || (best !== null && distance >= best.distance)) continue;
      const name = objectAt(terrain, hx, hy);
      if (name !== null && takes(name)) best = { at: { hx, hy }, distance };
    }
  }
  return best?.at ?? null;
}
