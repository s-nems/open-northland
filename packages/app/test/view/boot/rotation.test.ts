import { describe, expect, it } from 'vitest';
import { rotationOrder } from '../../../src/view/boot/rotation.js';

const POOL = ['01-a.jpg', '02-b.jpg', '03-c.jpg', '04-d.jpg'];

describe('rotationOrder', () => {
  it('leads with the still already on screen and visits every other still once', () => {
    const order = rotationOrder(POOL, '03-c.jpg', () => 0.31);
    expect(order[0]).toBe('03-c.jpg');
    expect([...order].sort()).toEqual([...POOL].sort());
  });

  it('ignores a still the pool no longer has, and handles empty and single-image pools', () => {
    expect(rotationOrder(POOL, '09-gone.jpg', () => 0.99)).toEqual(POOL);
    expect(rotationOrder([], null, () => 0.5)).toEqual([]);
    expect(rotationOrder(['01-a.jpg'], '01-a.jpg', () => 0.5)).toEqual(['01-a.jpg']);
  });
});
