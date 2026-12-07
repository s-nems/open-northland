import type { SubMapId } from '@open-northland/data';
import type { History } from '../history/index.js';
import { type CatalogueText, type MapModel, NO_OBJECT, scopeOf } from '../model/index.js';
import { beginStroke, type Stroke } from '../terrain/brush-stroke.js';
import { assertTintColour } from '../terrain/tint-stroke.js';

/** A stroke of the Objects stage's „Barwa”, stamped with the node indexes a brush covers. */
export type ObjectTintStroke = Stroke<Iterable<number>>;

/**
 * Begins a stroke of „Barwa” on the main map or sub-map `subMap`: every landscape object a stamp covers
 * takes `colour`, `NEUTRAL_TINT` taking its tint off. One stroke is one terrain edit and one undo step
 * of the Objects stage, named by `name`; a node without an object is passed over. Throws for a value
 * that is no `0xRRGGBB` colour, before it opens a step.
 */
export function beginObjectTintStroke(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  colour: number,
  name: CatalogueText,
): ObjectTintStroke {
  assertTintColour(colour, 'object tint stroke');
  const { lanes } = scopeOf(model, subMap).terrain;
  return beginStroke(model, history, subMap, { name, stage: 'objects' }, (edit) => ({
    write(nodes) {
      for (const node of nodes) {
        if ((lanes.objectType[node] ?? NO_OBJECT) === NO_OBJECT || lanes.objectTint[node] === colour)
          continue;
        edit.set('objectTint', node, colour);
      }
    },
    upkeep: null,
  }));
}
