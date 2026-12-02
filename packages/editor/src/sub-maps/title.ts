import type { SubMapId } from '@open-northland/data';
import { clipText, MAX_TITLE_CHARS, type MetaDocument } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import type { MapModel } from '../model/index.js';
import { setText } from '../texts/edit.js';
import { mapTexts } from '../texts/map-texts.js';

/** Why a title names no sub-map: it is empty, or the sub-map at 1-based place `place` carries it. */
export type TitleRefusal =
  | { readonly refused: 'empty' }
  | { readonly refused: 'taken'; readonly place: number };

/** A title as a sub-map takes it: trimmed and cut to what the format holds. */
export const subMapTitle = (typed: string): string => clipText(typed.trim(), MAX_TITLE_CHARS).trim();

/**
 * Why `typed` cannot name a sub-map in the map's required language: it is empty, or another sub-map
 * carries it there, so a rule's list would name two alike; null where it can. `renamed` is the sub-map
 * the title is for, which may keep its own.
 */
export function subMapTitleRefusal(
  meta: MetaDocument,
  typed: string,
  renamed: SubMapId | null,
): TitleRefusal | null {
  const title = subMapTitle(typed);
  if (title === '') return { refused: 'empty' };
  const at = meta.subMaps.findIndex(
    (subMap) => subMap.id !== renamed && subMap.title[meta.language] === title,
  );
  return at < 0 ? null : { refused: 'taken', place: at + 1 };
}

/**
 * Names sub-map `id` `typed` in the map's required language as one undo step of the Rules stage, as
 * „Teksty i pliki” writes a sub-map's title; refuses a title {@link subMapTitleRefusal} refuses. Throws
 * for a sub-map the map does not list.
 */
export function renameSubMap(
  model: MapModel,
  history: History,
  id: SubMapId,
  typed: string,
): TitleRefusal | null {
  const refused = subMapTitleRefusal(model.meta, typed, id);
  if (refused !== null) return refused;
  const entry = mapTexts(model).entryOf({ kind: 'subMapTitle', subMap: id });
  if (entry === undefined) throw new Error(`sub-maps: the map lists no sub-map ${id}`);
  const edit = setText(model, entry, model.meta.language, subMapTitle(typed));
  commitDocumentEdit(model, history, { stage: 'rules', subMap: null, step: edit.step, swaps: edit.swaps });
  return null;
}
