import { commitDocumentEdit, type History } from '../../history/index.js';
import { type MapModel, NO_OBJECT, scopeOf } from '../../model/index.js';
import { nodeIndex, onLattice } from '../../objects/nodes.js';
import type { RecipeEdit } from './writer.js';

/**
 * Puts recipe `edit` in place as one undo step: the objects it lays on the shown map, or the fields it
 * gives one of them standing there already, then its documents. A node off the map, or holding another
 * object since the recipe was planned, throws before anything is written: the form asks for a free node
 * or that object.
 */
export function commitRecipe(model: MapModel, history: History, edit: RecipeEdit): void {
  if (edit.refused !== null) throw new Error(`rules: a refused recipe (${edit.refused}) is not committed`);
  const { subMap, step, stage } = edit.edit;
  const objects = edit.objects ?? [];
  const { terrain } = scopeOf(model, subMap);
  /** Whether node `(hx, hy)` is free, or holds an object of `name`. */
  const takes = ({ hx, hy, name }: (typeof objects)[number]): boolean => {
    if (!onLattice(terrain, hx, hy)) return false;
    const type = terrain.lanes.objectType[nodeIndex(terrain, hx, hy)] ?? NO_OBJECT;
    return type === NO_OBJECT || terrain.names.objects[type] === name;
  };
  for (const object of objects)
    if (!takes(object)) throw new Error(`rules: node ${object.hx}, ${object.hy} takes no ${object.name}`);
  history.begin(step);
  try {
    if (objects.length > 0) {
      const laid = model.editTerrain(subMap);
      let change = null;
      try {
        for (const object of objects) {
          const node = nodeIndex(terrain, object.hx, object.hy);
          laid.set('objectType', node, laid.nameIndex('objects', object.name));
          laid.set('objectLevel', node, object.level);
          if (object.chest !== undefined) laid.set('objectChest', node, object.chest);
        }
      } finally {
        change = laid.finish({ name: step, stage });
      }
      if (change !== null) history.record(change);
    }
    commitDocumentEdit(model, history, edit.edit);
  } finally {
    history.end();
  }
}
