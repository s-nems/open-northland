import { expect, it } from 'vitest';
import { pageSpans } from '../../../../src/entries/main-menu/ranking/paged-table.js';

it('holds every row once, the first answer whole wherever it begins', () => {
  expect(pageSpans(120, 0)).toEqual([
    { from: 0, count: 50 },
    { from: 50, count: 50 },
    { from: 100, count: 20 },
  ]);
  expect(pageSpans(120, 63)).toEqual([
    { from: 0, count: 13 },
    { from: 13, count: 50 },
    { from: 63, count: 50 },
    { from: 113, count: 7 },
  ]);
  expect(pageSpans(0, 0)).toEqual([]);
});
