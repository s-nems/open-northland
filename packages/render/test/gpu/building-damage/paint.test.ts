import { describe, expect, it } from 'vitest';
import { DamagePaintCache, type DamageRaster } from '../../../src/gpu/building-damage/paint-cache.js';
import { analyseSurface, scarSurface } from '../../../src/gpu/building-damage/surface.js';

function raster(seed: number, width = 48): DamageRaster {
  const height = 64;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const backing = pixels.slice();
  for (let y = 4; y < height - 4; y++)
    for (let x = 4; x < width - 4; x++) {
      const at = (y * width + x) * 4;
      pixels.set([150 + (x % 7), 112, 73 + (y % 5), y === 4 ? 160 : 255], at);
      if (x % 9 < 3) backing.set([65, 43, 28, 255], at);
    }
  return { pixels, backing, width, height, fractures: analyseSurface(pixels, width, height, seed) };
}

/** Byte comparison; deep equality over every bake costs seconds. */
function expectSameBytes(actual: Uint8ClampedArray, expected: Uint8ClampedArray, what: string): void {
  const bytes = (view: Uint8ClampedArray): Buffer =>
    Buffer.from(view.buffer, view.byteOffset, view.byteLength);
  expect(bytes(actual).equals(bytes(expected)), what).toBe(true);
}

describe('building damage endpoint cache', () => {
  it('matches independent bakes while damage and repair cross every blend interval', () => {
    const surface = raster(73);
    const pristine = surface.pixels.slice();
    const cache = new DamagePaintCache();
    for (const direction of [1, -1]) {
      for (let step = 0; step <= 96; step++) {
        const level = direction > 0 ? step / 16 : 6 - step / 16;
        expectSameBytes(
          cache.paint(surface, level),
          scarSurface(
            surface.pixels,
            surface.width,
            surface.height,
            surface.fractures,
            level,
            surface.backing,
          ),
          `cached paint at level ${level} matches an independent bake`,
        );
      }
    }
    expectSameBytes(surface.pixels, pristine, 'source pixels stay pristine');
    expect(cache.stats.endpointPaints).toBeLessThan(20);
  });
});
