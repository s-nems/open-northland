import { describe, expect, it } from 'vitest';
import { randomStill } from '../../../src/view/boot/backdrop-stills.js';

const POOL = ['01-a.jpg', '02-b.jpg', '03-c.jpg', '04-d.jpg'];

describe('randomStill', () => {
  it('draws from the pool by the injected rng, never the still already seen', () => {
    expect(randomStill(POOL, null, () => 0)).toBe('01-a.jpg');
    expect(randomStill(POOL, null, () => 0.99)).toBe('04-d.jpg');
    for (const r of [0, 0.3, 0.6, 0.99]) expect(randomStill(POOL, '01-a.jpg', () => r)).not.toBe('01-a.jpg');
  });

  it('repeats a lone still rather than leaving the menu with nothing, and reads an empty pool as none', () => {
    expect(randomStill(['01-a.jpg'], '01-a.jpg', () => 0.5)).toBe('01-a.jpg');
    expect(randomStill([], null, () => 0.5)).toBeNull();
  });
});
