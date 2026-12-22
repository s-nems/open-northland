import { describe, expect, it } from 'vitest';
import { createTravelledRange } from '../../src/layers/travelled-range.js';

describe('the nodes an undo changed', () => {
  it('joins every change of one undo and holds none of the edits made before it', async () => {
    const range = createTravelledRange();
    range.add({ x0: 90, x1: 99, y0: 90, y1: 99 });
    await Promise.resolve();
    expect(range.take()).toBeNull();
    range.add({ x0: 2, x1: 4, y0: 3, y1: 3 });
    range.add({ x0: 8, x1: 8, y0: 1, y1: 5 });
    expect([range.take(), range.take()]).toEqual([{ x0: 2, x1: 8, y0: 1, y1: 5 }, null]);
  });
});
