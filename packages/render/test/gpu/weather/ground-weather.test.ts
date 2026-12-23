import { BufferImageSource, Mesh } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { makeElevationField, NO_WATER, WaterGrid } from '../../../src/data/terrain/index.js';
import { buildWeatherField } from '../../../src/data/weather/field.js';
import type { WeatherConditions } from '../../../src/data/weather/types.js';
import { buildGroundMask } from '../../../src/gpu/weather/ground-mask.js';
import { type WeatherCoverTarget, WeatherGround } from '../../../src/gpu/weather/ground-weather.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

const WIDTH = 20;
const HEIGHT = 20;
const VIEW = { camera: { offsetX: 0, offsetY: 0, scale: 1 }, screenW: 640, screenH: 360 };
const TERRAIN = {
  width: WIDTH,
  height: HEIGHT,
  water: NO_WATER,
  elevation: makeElevationField(undefined, 0, 0),
};

function snowField(density: number) {
  return buildWeatherField(
    [{ weather: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 2 * WIDTH - 1, hy: 2 * HEIGHT - 1 }, density }],
    2 * WIDTH,
    2 * HEIGHT,
  );
}

const SNOWING: WeatherConditions = {
  amounts: { rain: 0, snow: 0.5, sand: 0 },
  storm: 0,
  windX: 30,
  windY: 0,
  gust: 0,
  flash: 0,
  strikes: [],
};

/** Records every cover and clock the ground hands a target. */
function recorder(): WeatherCoverTarget & { calls: (Uint8Array | null)[]; rain: number[] } {
  const calls: (Uint8Array | null)[] = [];
  const rain: number[] = [];
  return {
    calls,
    rain,
    setWeatherCover: (texels) => calls.push(texels === null ? null : texels.slice()),
    setWeatherCoverClock: (_seconds, falling) => rain.push(falling),
  };
}

function rainField(density: number) {
  return buildWeatherField(
    [{ weather: 'rain', min: { hx: 0, hy: 0 }, max: { hx: 2 * WIDTH - 1, hy: 2 * HEIGHT - 1 }, density }],
    2 * WIDTH,
    2 * HEIGHT,
  );
}

const RAINING: WeatherConditions = { ...SNOWING, amounts: { rain: 0.5, snow: 0, sand: 0 } };

describe('WeatherGround', () => {
  it('never switches the terrain cover on over a dry map', () => {
    const target = recorder();
    const ground = new WeatherGround([target]);
    ground.setTerrain(TERRAIN);
    ground.setField(snowField(0));
    for (let t = 0; t < 5; t += 0.1) ground.update(null, VIEW, t);
    expect(target.calls.every((c) => c === null)).toBe(true);
    expect(ground.container.children.every((c) => !c.visible)).toBe(true);
    ground.destroy();
  });

  it('shows the cover and reactions again when switched back on', () => {
    const target = recorder();
    const ground = new WeatherGround([target]);
    ground.setTerrain(TERRAIN);
    ground.setField(snowField(5000));
    ground.update(SNOWING, VIEW, 0);
    ground.setEnabled(false);
    ground.update(SNOWING, VIEW, 1);
    expect(target.calls.at(-1)).toBeNull();
    ground.setEnabled(true);
    ground.update(SNOWING, VIEW, 2);
    expect(target.calls.at(-1)?.[1]).toBe(255);
    expect(ground.container.children.some((c) => c.visible)).toBe(true);
    ground.destroy();
  });
});

describe('WeatherGround cover targets', () => {
  it('clears the previous map cover from every target when the next map opens dry', () => {
    const terrain = recorder();
    const decor = recorder();
    const ground = new WeatherGround([terrain, decor]);
    ground.setTerrain(TERRAIN);
    ground.setField(snowField(5000));
    ground.update(SNOWING, VIEW, 0);
    ground.setTerrain(TERRAIN);
    ground.setField(null);
    ground.update(null, VIEW, 1);
    expect(decor.calls.at(-1)).toBeNull();
    expect(terrain.calls.at(-1)).toBeNull();
    ground.destroy();
  });
});

describe('WeatherGround after a region edit', () => {
  const cells = WIDTH * HEIGHT;
  /** The mask texture the reactions sample. */
  function maskTexture(ground: WeatherGround): BufferImageSource | undefined {
    const resources = ground.container.children.find((child) => child instanceof Mesh)?.shader?.resources;
    return resources?.uGroundTex as BufferImageSource | undefined;
  }

  it('rewrites the edited cells of the mask and uploads their rows alone, a raised peak included', () => {
    const a = new Array<number>(cells).fill(0);
    const lanes = { patterns: ['block meadow 00', 'block water 01'], a, b: a };
    const elevation = Array.from({ length: cells }, (_, i) => (i * 7) % 50);
    const field = makeElevationField(elevation, WIDTH, HEIGHT);
    const ground = new WeatherGround([]);
    ground.setTerrain({ width: WIDTH, height: HEIGHT, water: NO_WATER, elevation: field });
    ground.setField(rainField(5000));
    ground.update(RAINING, VIEW, 0);
    const uploads: [number, number][] = [];
    const upload = vi.spyOn(BufferImageSource.prototype, 'update').mockImplementation(function (
      this: BufferImageSource,
      start = 0,
      end = Number.POSITIVE_INFINITY,
    ) {
      if (this === maskTexture(ground)) uploads.push([start, end]);
    });
    // A pond dug below the peak, then a hill raised far above it.
    const pond = { minCol: 3, maxCol: 6, minRow: 4, maxRow: 8 };
    const hill = { minCol: 12, maxCol: 14, minRow: 10, maxRow: 11 };
    for (const [box, pattern, height] of [
      [pond, 1, 10],
      [hill, 0, 200],
    ] as const) {
      for (let row = box.minRow; row <= box.maxRow; row++) {
        for (let col = box.minCol; col <= box.maxCol; col++) {
          a[row * WIDTH + col] = pattern;
          elevation[row * WIDTH + col] = height;
        }
      }
      const water = WaterGrid.of(lanes, WIDTH, HEIGHT)?.field ?? NO_WATER;
      field.raiseMaxLift(box);
      ground.updateGround(water, box);
      const texture = maskTexture(ground);
      expect([...((texture?.resource as Uint8Array | undefined) ?? [])]).toEqual([
        ...buildGroundMask(WIDTH, HEIGHT, water, field).data,
      ]);
      expect(uploads.at(-1)).toEqual([box.minRow * WIDTH, (box.maxRow + 1) * WIDTH]);
    }
    upload.mockRestore();
    ground.destroy();
  });
});
