import { Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { BoundsUnion } from '../../../../src/gpu/sprite-pool/layers/box.js';
import { addStretchedBox, placeStretched } from '../../../../src/gpu/sprite-pool/layers/stretch.js';

describe('stretched layer', () => {
  it('bounds exactly the quad it draws, an off-axis heading included', () => {
    const box = { ox: -10, oy: -20, drawnOy: -20, hiddenTop: 0, width: 20, height: 40 };
    const stretch = { along: Math.PI / 4, by: 0.8, across: 1 };
    const sprite = new Sprite();
    placeStretched(sprite, 1, box, stretch);
    sprite.updateLocalTransform();
    const corners = [
      [0, 0],
      [20, 0],
      [0, 40],
      [20, 40],
    ].map(([x, y]) => sprite.localTransform.apply({ x: x ?? 0, y: y ?? 0 }));
    const bounds = new BoundsUnion();
    addStretchedBox(bounds, box, stretch);
    expect(bounds.minX).toBeCloseTo(Math.min(...corners.map((c) => c.x)));
    expect(bounds.maxX).toBeCloseTo(Math.max(...corners.map((c) => c.x)));
    expect(bounds.minY).toBeCloseTo(Math.min(...corners.map((c) => c.y)));
    expect(bounds.maxY).toBeCloseTo(Math.max(...corners.map((c) => c.y)));
  });
});
