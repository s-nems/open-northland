import type { SubMapId } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import type { MapModel } from '../model/index.js';
import { setText } from '../texts/edit.js';
import { mapTexts } from '../texts/map-texts.js';

/**
 * Writes `typed` as the description of sub-map `id` in the map's required language as one undo step of
 * the Rules stage, as „Teksty i pliki” writes a text: trimmed and cut to what the format holds, and an
 * empty one takes the language off. Throws for a sub-map the map does not list.
 */
export function describeSubMap(model: MapModel, history: History, id: SubMapId, typed: string): void {
  const entry = mapTexts(model).entryOf({ kind: 'subMapDescription', subMap: id });
  if (entry === undefined) throw new Error(`sub-maps: the map lists no sub-map ${id}`);
  const edit = setText(model, entry, model.meta.language, typed);
  commitDocumentEdit(model, history, { stage: 'rules', subMap: null, step: edit.step, swaps: edit.swaps });
}
