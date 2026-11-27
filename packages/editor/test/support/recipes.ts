import type { BriefingDocument, ScriptDocument, StringsDocument } from '@open-northland/data/map-format';
import { commitDocumentEdit, createHistory } from '../../src/history/index.js';
import type { MapModel } from '../../src/model/index.js';
import type { RecipeEdit } from '../../src/rules/recipes/writer.js';

/** The documents `written` leaves `model` with, committed as the editor commits a recipe. */
export function swapped(
  model: MapModel,
  written: RecipeEdit,
): { script: ScriptDocument; strings: StringsDocument; briefing: BriefingDocument } {
  if (written.refused !== null) throw new Error(`the recipe was refused: ${written.refused}`);
  commitDocumentEdit(model, createHistory(), written.edit);
  return model.main;
}
