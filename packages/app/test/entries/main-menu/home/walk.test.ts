import { expect, it } from 'vitest';
import { type Box, nextBox } from '../../../../src/entries/main-menu/home/walk.js';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const FIRST = box(88, 500, 460, 52);
const LAST = box(88, 552, 460, 52);
const LEFT_CELL = box(88, 640, 230, 39);
const RIGHT_CELL = box(318, 640, 230, 39);
const FOOT = box(380, 1000, 100, 37);
const NEWS = box(1500, 1000, 300, 28);
const BOXES = [FIRST, LAST, LEFT_CELL, RIGHT_CELL, FOOT, NEWS];
const step = (from: Box, key: string): Box | undefined => BOXES[nextBox(BOXES, from, key) ?? -1];

it('leads to the nearest control straight ahead before a nearer one off to the side', () => {
  expect(step(FIRST, 'ArrowDown')).toBe(LAST);
  expect(step(LAST, 'ArrowUp')).toBe(FIRST);
  expect(step(LEFT_CELL, 'ArrowRight')).toBe(RIGHT_CELL);
  expect(step(RIGHT_CELL, 'ArrowUp')).toBe(LAST);
  // The cell's middle is a little to the right of the foot's, but far above it.
  expect(step(FOOT, 'ArrowRight')).toBe(NEWS);
});

it('stays where nothing lies that way', () => {
  expect(nextBox(BOXES, FIRST, 'ArrowUp')).toBeNull();
  expect(nextBox(BOXES, LEFT_CELL, 'ArrowLeft')).toBeNull();
  // The cells below lie under the entry, not beside it.
  expect(nextBox(BOXES, LAST, 'ArrowLeft')).toBeNull();
  expect(step(LAST, 'ArrowRight')).not.toBe(RIGHT_CELL);
  expect(nextBox(BOXES, FIRST, 'Enter')).toBeNull();
});
