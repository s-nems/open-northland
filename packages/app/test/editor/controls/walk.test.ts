import { describe, expect, it } from 'vitest';
import { gridWalk, lineWalk, rowWalk } from '../../../src/editor/controls/walk.js';

describe('rowWalk', () => {
  it('steps round the ends of a tab row with the arrows and goes to its ends with Home and End', () => {
    expect(rowWalk('ArrowRight', 4, 5)).toBe(0);
    expect(rowWalk('ArrowLeft', 0, 5)).toBe(4);
    expect(rowWalk('End', 1, 5)).toBe(4);
    expect(rowWalk('Home', 3, 5)).toBe(0);
    expect(rowWalk('ArrowDown', 3, 5)).toBeNull();
  });

  it('stops at the ends of a row that does not wrap', () => {
    expect(rowWalk('ArrowRight', 4, 5, false)).toBe(4);
    expect(rowWalk('ArrowLeft', 0, 5, false)).toBe(0);
    expect(rowWalk('ArrowRight', 1, 5, false)).toBe(2);
  });
});

describe('lineWalk', () => {
  it('steps a line up or down without passing an end, and goes to the ends with Home and End', () => {
    expect(lineWalk('ArrowDown', -1, 3)).toBe(0);
    expect(lineWalk('ArrowDown', 2, 3)).toBe(2);
    expect(lineWalk('ArrowUp', 0, 3)).toBe(0);
    expect(lineWalk('End', 0, 3)).toBe(2);
    expect(lineWalk('Home', 2, 3)).toBe(0);
    expect(lineWalk('ArrowLeft', 1, 3)).toBeNull();
    expect(lineWalk('ArrowDown', 0, 0)).toBeNull();
  });
});

describe('gridWalk', () => {
  const columns = [3, 1, 2];
  const press = (key: string, ctrlKey = false) => ({ key, ctrlKey, metaKey: false });
  it('steps along a line and from line to line without passing an end', () => {
    expect(gridWalk(press('ArrowRight'), { line: 0, column: 1 }, columns)).toEqual({ line: 0, column: 2 });
    expect(gridWalk(press('ArrowRight'), { line: 0, column: 2 }, columns)).toBeNull();
    expect(gridWalk(press('ArrowLeft'), { line: 2, column: 0 }, columns)).toBeNull();
    expect(gridWalk(press('ArrowUp'), { line: 0, column: 0 }, columns)).toBeNull();
    expect(gridWalk(press('ArrowDown'), { line: 2, column: 1 }, columns)).toBeNull();
  });

  it('keeps the place in the line as far as the next line reaches', () => {
    expect(gridWalk(press('ArrowDown'), { line: 0, column: 2 }, columns)).toEqual({ line: 1, column: 0 });
    expect(gridWalk(press('ArrowUp'), { line: 2, column: 1 }, columns)).toEqual({ line: 1, column: 0 });
  });

  it("goes to a line's ends with Home and End, and to the first and the last line with Ctrl", () => {
    expect(gridWalk(press('End'), { line: 0, column: 0 }, columns)).toEqual({ line: 0, column: 2 });
    expect(gridWalk(press('Home'), { line: 2, column: 1 }, columns)).toEqual({ line: 2, column: 0 });
    expect(gridWalk(press('End', true), { line: 0, column: 2 }, columns)).toEqual({ line: 2, column: 0 });
    expect(gridWalk(press('Home', true), { line: 2, column: 1 }, columns)).toEqual({ line: 0, column: 0 });
    expect(gridWalk(press('Enter'), { line: 0, column: 0 }, columns)).toBeNull();
  });
});
