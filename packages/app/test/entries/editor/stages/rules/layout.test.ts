import type { Folder } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  itemsInView,
  layOut,
  listItems,
  stuckHeading,
} from '../../../../../src/entries/editor/stages/rules/layout.js';

const HEIGHTS = { folder: 30, rule: 20 };

function folder(id: `f${number}`, rules: number, first: number): Folder {
  return {
    id,
    rules: Array.from({ length: rules }, (_, at) => ({
      id: `r${first + at}` as const,
      active: true,
      visible: false,
      require: 'all' as const,
      conditions: [],
      actions: [],
    })),
  };
}

const FOLDERS = [folder('f1', 3, 1), folder('f2', 2, 4), folder('f3', 0, 6)];
const keys = (items: ReturnType<typeof listItems>) =>
  items.map((item) => (item.kind === 'folder' ? `${item.folder} ${item.shown}/${item.total}` : item.rule));

describe('the rule list lines', () => {
  it('lists every folder in run order, a folded one without its rules', () => {
    const items = listItems(
      FOLDERS,
      () => true,
      (id) => id !== 'f2',
      false,
    );
    expect(keys(items)).toEqual(['f1 3/3', 'r1', 'r2', 'r3', 'f2 2/2', 'f3 0/0']);
  });

  it('while filtered leaves out a folder without a match and opens every other one', () => {
    const items = listItems(
      FOLDERS,
      (rule) => rule === 'r2' || rule === 'r5',
      () => false,
      true,
    );
    expect(keys(items)).toEqual(['f1 1/3', 'r2', 'f2 1/2', 'r5']);
  });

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

  it('keeps the heading of the folder under the top edge, pushed up by the next heading', () => {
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
    expect(stuckHeading(layout, 40, HEIGHTS.folder)).toEqual({ item: 0, offset: 0 });
    // f2's heading starts at 90, 20 px below the top edge at 70: the stuck heading moves up 10 px.
    expect(stuckHeading(layout, 70, HEIGHTS.folder)).toEqual({ item: 0, offset: -10 });
    expect(stuckHeading(layout, 125, HEIGHTS.folder)).toEqual({ item: 4, offset: 0 });
  });
});
