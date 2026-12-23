import type { Folder } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { itemsInView, layOut, listItems } from '../../../../src/stages/rules/list/layout.js';

const HEIGHTS = { folder: 30, rule: 20 };

function folder(id: `f${number}`, rules: number, first: number): Folder {
  return {
    id,
    rules: Array.from({ length: rules }, (_, at) => ({
      id: `r${first + at}` as const,
      active: true,
      require: 'all' as const,
      conditions: [],
      actions: [],
    })),
  };
}

const FOLDERS = [folder('f1', 3, 1), folder('f2', 2, 4), folder('f3', 0, 6)];

describe('the rule list lines', () => {
  it('draws only the lines that reach into the view and its margin', () => {
    // Tops: f1 0, r1 30, r2 50, r3 70, f2 90, r4 120, r5 140, f3 160; 190 in all.
    const layout = layOut(
      listItems(
        FOLDERS,
        () => true,
        () => true,
        false,
      ),
      (item) => HEIGHTS[item.kind],
      (item) => item.kind === 'folder',
    );
    expect(layout.height).toBe(190);
    expect(itemsInView(layout, 55, 40, 0)).toEqual({ from: 2, to: 5 });
    expect(itemsInView(layout, 55, 40, 20)).toEqual({ from: 1, to: 5 });
    expect(itemsInView(layout, 0, 1000, 0)).toEqual({ from: 0, to: 8 });
  });
});
