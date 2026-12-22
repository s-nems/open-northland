import { describe, expect, it } from 'vitest';
import { gridWalk, rowWalk } from '../../src/controls/walk.js';

describe('rowWalk', () => {
  it('steps round the ends of a tab row with the arrows and goes to its ends with Home and End', () => {
    expect(rowWalk('ArrowRight', 4, 5)).toBe(0);
    expect(rowWalk('ArrowLeft', 0, 5)).toBe(4);
    expect(rowWalk('End', 1, 5)).toBe(4);
    expect(rowWalk('Home', 3, 5)).toBe(0);
    expect(rowWalk('ArrowDown', 3, 5)).toBeNull();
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
});
