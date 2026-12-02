import type { DropPlace } from '@open-northland/editor/rules';
import type { FolderId, RuleId } from '@open-northland/map-format';
import { type ListLayout, lineAt } from '../layout.js';

/** Where dragged rules land: on a folder's heading, at the end of that folder, or between two lines,
 *  before rule `before` of `folder` or at its end for null, the insertion line `y` px down the list. */
export type DropTarget =
  | { readonly kind: 'folder'; readonly folder: FolderId; readonly line: number }
  | {
      readonly kind: 'between';
      readonly folder: FolderId;
      readonly before: RuleId | null;
      readonly y: number;
    };

/** Where rules dropped on `target` go. */
export const placeOf = (target: DropTarget): DropPlace =>
  target.kind === 'folder'
    ? { folder: target.folder, before: null }
    : { folder: target.folder, before: target.before };

/**
 * The target under height `y` of the list: a heading takes the rules into its folder, the upper half
 * of a row puts them before it and the lower half after it, which after a folder's last row is that
 * folder's end. Under the last line the rules go where the last line's lower half puts them. With
 * `headingsOnly` only a heading takes them, so a filtered list, whose hidden rules make a place
 * between two rows ambiguous, never drops between them.
 */
export function dropTarget(layout: ListLayout, y: number, headingsOnly: boolean): DropTarget | null {
  const { items, tops } = layout;
  const below = y >= layout.height;
  const index = below ? items.length - 1 : lineAt(layout, y);
  const item = items[index];
  const top = tops[index];
  if (item === undefined || top === undefined) return null;
  if (item.kind === 'folder') return { kind: 'folder', folder: item.folder, line: index };
  if (headingsOnly) return null;
  const bottom = tops[index + 1] ?? layout.height;
  if (!below && y < (top + bottom) / 2)
    return { kind: 'between', folder: item.folder, before: item.rule, y: top };
  const next = items[index + 1];
  const before = next?.kind === 'rule' ? next.rule : null;
  return { kind: 'between', folder: item.folder, before, y: bottom };
}
