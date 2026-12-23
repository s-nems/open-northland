import { describe, expect, it } from 'vitest';
import { SpriteDepthOrder } from '../../../../src/data/scene/build/depth-order.js';
import type { SpriteDrawItem } from '../../../../src/data/scene/draw-item.js';

const item = (ref: number, depth: number): SpriteDrawItem => ({
  kind: 'settler',
  ref,
  depth,
  x: 0,
  y: 0,
  state: 'idle',
});
const oracle = (items: SpriteDrawItem[]) => [...items].sort((a, b) => a.depth - b.depth || a.ref - b.ref);

describe('retained scene depth order', () => {
  it('matches the total order while members enter, leave, repeat a ref and teleport', () => {
    const order = new SpriteDepthOrder();
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const depthOf = new Map<number, number>();
    for (let frame = 0; frame < 60; frame++) {
      const items: SpriteDrawItem[] = [];
      for (let ref = 0; ref < 120; ref++) {
        if (random() < 0.15) continue;
        const moved = (depthOf.get(ref) ?? random() * 50) + (random() < 0.1 ? random() * 40 - 20 : 0);
        depthOf.set(ref, moved);
        items.push(item(ref, Math.round(moved)));
      }
      if (frame % 9 === 0) items.push(item(5, 3));
      items.sort(() => random() - 0.5);
      const expected = oracle(items);
      order.sort(items);
      expect(items).toEqual(expected);
    }
  });
});
