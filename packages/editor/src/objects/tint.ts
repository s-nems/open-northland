import { type SubMapId, VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import type { History } from '../history/index.js';
import { type CatalogueText, type MapModel, NO_OBJECT, NO_OBJECT_TINT, scopeOf } from '../model/index.js';
import { beginStroke, type Stroke } from '../terrain/brush-stroke.js';

/** A stroke of the Objects stage's „Barwa”, stamped with the node indexes a brush covers. */
export type ObjectTintStroke = Stroke<Iterable<number>>;

/**
 * Begins a stroke of „Barwa” on the main map or sub-map `subMap`: every landscape object a stamp covers
 * takes `entry` of the vertex colour table, `NO_OBJECT_TINT` taking its tint off. One stroke is one
 * terrain edit and one undo step of the Objects stage, named by `name`; a node without an object is
 * passed over. Throws for an entry the table does not hold, before it opens a step.
 */
export function beginObjectTintStroke(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  entry: number,
  name: CatalogueText,
): ObjectTintStroke {
  if (!Number.isInteger(entry) || entry < NO_OBJECT_TINT || entry >= VERTEX_PALETTE_ENTRIES)
    throw new RangeError(`object tint stroke: no entry ${entry} in the vertex colour table`);
  const { lanes } = scopeOf(model, subMap).terrain;
  return beginStroke(model, history, subMap, { name, stage: 'objects' }, (edit) => ({
    write(nodes) {
      for (const node of nodes) {
        if ((lanes.objectType[node] ?? NO_OBJECT) === NO_OBJECT || lanes.objectTint[node] === entry) continue;
        edit.set('objectTint', node, entry);
      }
    },
    upkeep: null,
  }));
}
