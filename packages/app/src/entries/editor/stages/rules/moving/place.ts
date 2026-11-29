import type { FolderId, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import { moveRule, moveRules, type ScriptEdit } from '@open-northland/editor/rules';
import type { DropTarget } from './target.js';

/** Where moved rules go: into `folder` before rule `before`, or at its end for null. */
export interface DropPlace {
  readonly folder: FolderId;
  readonly before: RuleId | null;
}

export const placeOf = (target: DropTarget): DropPlace =>
  target.kind === 'folder'
    ? { folder: target.folder, before: null }
    : { folder: target.folder, before: target.before };

/**
 * The move of rules `ids`, in run order, to `place`, as one undo step: one rule moves by `moveRule`, more
 * by `moveRules`, which gathers them there in run order. Null when it changes nothing, which makes no
 * step.
 */
export function moveEdit(
  script: ScriptDocument,
  ids: readonly RuleId[],
  place: DropPlace,
): ScriptEdit | null {
  const [only] = ids;
  if (only === undefined) return null;
  const edit =
    ids.length === 1
      ? moveRule(script, only, { folder: place.folder, at: placeAt(script, only, place) })
      : moveRules(script, ids, place.folder, place.before);
  return edit.script === edit.base ? null : edit;
}

/** The position in `place`'s folder rule `id` takes there, counted without it; a `before` that is the
 *  rule itself leaves it where it stands. */
function placeAt(script: ScriptDocument, id: RuleId, place: DropPlace): number {
  const rules = script.folders.find((folder) => folder.id === place.folder)?.rules ?? [];
  const anchor = rules.findIndex((rule) => rule.id === place.before);
  return rules.slice(0, anchor < 0 ? rules.length : anchor).filter((rule) => rule.id !== id).length;
}

/**
 * Where rules `ids`, in run order, go one place down (`by` 1) or up (-1) in the list: past the next
 * rule of their folder, or over the heading to the start of the next folder or the end of the one
 * before. Null at the first or last place of the script.
 */
export function stepPlace(script: ScriptDocument, ids: readonly RuleId[], by: 1 | -1): DropPlace | null {
  const anchor = by > 0 ? ids.at(-1) : ids[0];
  const { folders } = script;
  const folderAt = folders.findIndex((folder) => folder.rules.some((rule) => rule.id === anchor));
  const folder = folders[folderAt];
  if (folder === undefined) return null;
  const at = folder.rules.findIndex((rule) => rule.id === anchor);
  const passed = folder.rules[at + by];
  if (passed !== undefined) {
    const before = by > 0 ? (folder.rules[at + 2]?.id ?? null) : passed.id;
    return { folder: folder.id, before };
  }
  const next = folders[folderAt + by];
  if (next === undefined) return null;
  return { folder: next.id, before: by > 0 ? (next.rules[0]?.id ?? null) : null };
}
