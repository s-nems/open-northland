import { expect, it } from 'vitest';
import { type Box, nextBox } from '../../../../src/entries/main-menu/home/walk.js';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const CARD = box(88, 200, 460, 130);
const ROW = box(88, 350, 460, 52);
const LEFT_CELL = box(88, 440, 230, 39);
const RIGHT_CELL = box(318, 440, 230, 39);
const FOOT = box(380, 1000, 100, 37);
const NEWS = box(1500, 1000, 300, 28);
const BOXES = [CARD, ROW, LEFT_CELL, RIGHT_CELL, FOOT, NEWS];
const step = (from: Box, key: string): Box | undefined => BOXES[nextBox(BOXES, from, key) ?? -1];

it('leads to the nearest control straight ahead before a nearer one off to the side', () => {
  expect(step(CARD, 'ArrowDown')).toBe(ROW);
  expect(step(ROW, 'ArrowUp')).toBe(CARD);
  expect(step(LEFT_CELL, 'ArrowRight')).toBe(RIGHT_CELL);
  expect(step(RIGHT_CELL, 'ArrowUp')).toBe(ROW);
  // The cell's middle is a little to the right of the foot's, but far above it.
  expect(step(FOOT, 'ArrowRight')).toBe(NEWS);
});

it('stays where nothing lies that way', () => {
  expect(nextBox(BOXES, CARD, 'ArrowUp')).toBeNull();
  expect(nextBox(BOXES, LEFT_CELL, 'ArrowLeft')).toBeNull();
  expect(nextBox(BOXES, CARD, 'Enter')).toBeNull();
});
