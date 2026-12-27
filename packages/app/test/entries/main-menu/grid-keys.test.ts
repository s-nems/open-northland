// @vitest-environment jsdom

import { expect, it } from 'vitest';
import { gridStep } from '../../../src/entries/main-menu/grid-keys.js';

const COLUMNS = 4;
const COUNT = 10;
/** Ten cards in rows of four, which jsdom does not lay out itself. */
const cards = Array.from({ length: COUNT }, (_, place) => {
  const card = document.createElement('button');
  Object.defineProperty(card, 'offsetTop', { value: Math.floor(place / COLUMNS) });
  return card;
});
const step = (key: string, at: number): number | null => gridStep(key, at, cards, COUNT);

it('moves by a row, and to the last card where the row below is shorter', () => {
  expect([step('ArrowDown', 1), step('ArrowUp', 6), step('ArrowDown', 7)]).toEqual([5, 2, 9]);
});

it('stays in the first and the last row', () => {
  expect([step('ArrowUp', 2), step('ArrowDown', 8)]).toEqual([2, 8]);
  expect([step('ArrowLeft', 0), step('ArrowRight', 9)]).toEqual([0, 9]);
});

it('leaves other keys alone', () => {
  expect(step('Enter', 3)).toBeNull();
});
