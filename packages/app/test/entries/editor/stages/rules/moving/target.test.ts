import { describe, expect, it } from 'vitest';
import { type ListItem, layOut } from '../../../../../../src/entries/editor/stages/rules/layout.js';
import { dropTarget } from '../../../../../../src/entries/editor/stages/rules/moving/target.js';

const HEADING_PX = 30;
const ROW_PX = 20;
/** Folder f1 with r1, r2; folder f2 folded; folder f3 with r3. Tops 0, 30, 50, 70, 100, 130, height 150. */
const ITEMS: readonly ListItem[] = [
  { kind: 'folder', folder: 'f1', at: 0, shown: 2, total: 2, open: true },
  { kind: 'rule', rule: 'r1', folder: 'f1' },
  { kind: 'rule', rule: 'r2', folder: 'f1' },
  { kind: 'folder', folder: 'f2', at: 1, shown: 4, total: 4, open: false },
  { kind: 'folder', folder: 'f3', at: 2, shown: 1, total: 1, open: true },
  { kind: 'rule', rule: 'r3', folder: 'f3' },
];
const layout = layOut(
  ITEMS,
  (item) => (item.kind === 'folder' ? HEADING_PX : ROW_PX),
  (item) => item.kind === 'folder',
);

describe('the drop target of a drag in the rule list', () => {
  it('puts the rules before a row from its upper half and after it from its lower half', () => {
    expect(dropTarget(layout, 35, false)).toEqual({ kind: 'between', folder: 'f1', before: 'r1', y: 30 });
    expect(dropTarget(layout, 45, false)).toEqual({ kind: 'between', folder: 'f1', before: 'r2', y: 50 });
    // The lower half of a folder's last row is the folder's end, not the next folder's start.
    expect(dropTarget(layout, 65, false)).toEqual({ kind: 'between', folder: 'f1', before: null, y: 70 });
  });

  it('takes the rules into the folder of a heading, folded or not, and under the last line to its end', () => {
    expect(dropTarget(layout, 80, false)).toEqual({ kind: 'folder', folder: 'f2', line: 3 });
    expect(dropTarget(layout, 0, false)).toEqual({ kind: 'folder', folder: 'f1', line: 0 });
    expect(dropTarget(layout, 500, false)).toEqual({ kind: 'between', folder: 'f3', before: null, y: 150 });
  });

  it('drops on a heading alone while the list is filtered', () => {
    expect(dropTarget(layout, 35, true)).toBeNull();
    expect(dropTarget(layout, 100, true)).toEqual({ kind: 'folder', folder: 'f3', line: 4 });
    expect(
      dropTarget(
        layOut(
          [],
          () => ROW_PX,
          () => false,
        ),
        10,
        false,
      ),
    ).toBeNull();
  });
});
