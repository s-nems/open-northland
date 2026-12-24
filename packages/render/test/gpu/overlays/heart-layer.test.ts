import type { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  type LifeHeart,
  type LifeHeartFrame,
  LifeHeartLayer,
} from '../../../src/gpu/overlays/heart-layer.js';
import { ONE, tileToScreen } from '../../../src/index.js';
import { drawnGeometry } from '../../support/fixtures.js';

/**
 * The heart is a life gauge: the faction-coloured fill is the silhouette cut at the bottom `life`
 * fraction of its height. Pinned against the full-life fill rather than the shape's constants, so
 * replacing the placeholder art cannot fail these.
 */

const heart = (life: number, colour = 0xff0000): LifeHeart => ({ id: 1, x: ONE, y: ONE, colour, life });

/** A heart node's children are drained, fill, rim, in that order. */
function drawnFill(layer: LifeHeartLayer, h: LifeHeart): Graphics {
  layer.draw({ hearts: [h] });
  const node = layer.container.children[0] as Container;
  return node.children[1] as Graphics;
}

/** The fill's local bounds; the tip sits at y 0 and the heart grows up into negative y. */
function fillBounds(layer: LifeHeartLayer, h: LifeHeart): { minY: number; maxY: number } {
  const { minY, maxY } = drawnFill(layer, h).getLocalBounds();
  return { minY, maxY };
}

describe('LifeHeartLayer - the fill level is the life fraction', () => {
  it('cuts the fill to the bottom half at half life - it drains from the top, not the tip', () => {
    const layer = new LifeHeartLayer();
    const full = fillBounds(layer, heart(1));
    const half = fillBounds(new LifeHeartLayer(), heart(0.5));
    expect(full.minY).toBeLessThan(0);
    expect(half.minY).toBeCloseTo(full.minY / 2);
    expect(half.maxY).toBeCloseTo(full.maxY); // the bottom stays pinned at the tip
    expect(drawnFill(layer, heart(0.5)).mask).toBeFalsy();
  });
});

describe('LifeHeartLayer - the empty part', () => {
  /** WCAG relative luminance of a packed `0xRRGGBB`. */
  function luminance(colour: number): number {
    const linear = (shift: number): number => {
      const c = ((colour >> shift) & 0xff) / 0xff;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0);
  }
  function contrast(a: number, b: number): number {
    const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  }
  function fillColour(graphics: Container | undefined): number {
    const [first] = (graphics as Graphics).context.instructions;
    if (first?.action !== 'fill') throw new Error('no fill drawn');
    return first.data.style.color;
  }

  /** Dark, mid and bright players; a dark one's shade toward black reaches a contrast of 2 at most. */
  it.each([
    ['blue', 0x2f62d8],
    ['black', 0x2c2c2c],
    ['navy', 0x172e73],
    ['green', 0x2f9e33],
    ['azure', 0x2e96e6],
    ['grey', 0x9a9a9a],
    ['yellow', 0xe6d33e],
    ['white', 0xf5f5f5],
  ])('stands apart from the filled part for the %s player', (_, colour) => {
    const layer = new LifeHeartLayer();
    layer.draw({ hearts: [heart(0.5, colour)] });
    const [drained, fill] = (layer.container.children[0] as Container).children;
    expect(fillColour(fill)).toBe(colour);
    expect(contrast(fillColour(drained), colour)).toBeGreaterThan(2.4);
  });
});

/** The shared mark anchor picks the estimate; these pin what the heart layer contributes to it - its own
 *  back height and float gap. */
describe('LifeHeartLayer back anchoring', () => {
  const HEART_GAP = 4;
  function tipOf(frame: LifeHeartFrame): { x: number; y: number } {
    const layer = new LifeHeartLayer();
    layer.draw(frame);
    const node = layer.container.children[0] as Container;
    return { x: node.position.x, y: node.position.y };
  }

  it('floats the gap above the drawn sprite box, centred on it', () => {
    const bounds = { minX: 100, minY: 40, maxX: 140, maxY: 100 };
    const tip = tipOf({ hearts: [heart(1)], drawn: drawnGeometry({ boundsOf: () => bounds }) });
    expect(tip.x).toBe(120);
    expect(tip.y).toBe(40 - HEART_GAP);
  });
});

describe('LifeHeartLayer viewport cull', () => {
  const culled = heart(1);
  /** The layer culls on the raw projection of the heart's own position. */
  const p = tileToScreen(culled.x / ONE, culled.y / ONE);
  const framing = { minX: p.x - 100, minY: p.y - 100, maxX: p.x + 100, maxY: p.y + 100 };
  const excluding = { minX: p.x + 1000, minY: p.y + 1000, maxX: p.x + 2000, maxY: p.y + 2000 };

  it('retires the pooled node when its unit scrolls off-screen, and re-mints it on return', () => {
    const layer = new LifeHeartLayer();
    layer.draw({ hearts: [culled] }, framing);
    expect(layer.container.children.length).toBe(1);

    layer.draw({ hearts: [culled] }, excluding);
    expect(layer.container.children.length).toBe(0);

    layer.draw({ hearts: [culled] }, framing);
    expect(layer.container.children.length).toBe(1);
  });
});
