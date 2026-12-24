import type { MapObjectSprite } from '@open-northland/render';
import type { Simulation } from '@open-northland/sim';
import { Texture } from 'pixi.js';
import { expect, it, vi } from 'vitest';
import { bindScriptLandscapes } from '../../../src/view/script/landscapes.js';

/** Let the host's answers land: each resolves a microtask after it was asked. */
const landed = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const FLAMES = [{ x: 40, y: 80 }];

function sprite(): MapObjectSprite {
  return { x: 0, y: 0, source: Texture.EMPTY.source, frames: [], scale: 1, decor: false, phase: 0 };
}

it('hydrates saved replacements and reconciles later removals without rebuilding unchanged objects', async () => {
  let state: ReturnType<Simulation['landscapeEdits']> = {
    revision: 1,
    removed: [0],
    added: [{ id: 10, typeId: 7, hx: 2, hy: 2, level: 1 }],
    tints: new Uint32Array(0),
    tintColumns: 0,
  };
  const initial = sprite();
  const replacement = sprite();
  const surface = {
    addMapObjects: vi.fn(),
    removeMapObject: vi.fn(),
    removeGroundWave: vi.fn(),
    awaitFlames: vi.fn(),
  };
  const factory = vi.fn(() => replacement);
  const landscapes = bindScriptLandscapes(
    { landscapeEdits: () => Promise.resolve(state) },
    surface,
    new Map([[0, initial]]),
    { spriteFor: factory, flames: FLAMES },
    new Map(),
  );
  await landed();
  expect(surface.removeMapObject).toHaveBeenCalledWith(initial);
  expect(surface.addMapObjects).toHaveBeenCalledExactlyOnceWith([replacement]);
  landscapes.onEvents([{ kind: 'missionLandscapeChanged' }]);
  await landed();
  expect(factory).toHaveBeenCalledTimes(1);
  expect(surface.removeMapObject).toHaveBeenCalledTimes(1);
  state = { ...state, revision: 2, added: [] };
  landscapes.onEvents([{ kind: 'missionLandscapeChanged' }]);
  await landed();
  expect(surface.removeMapObject).toHaveBeenLastCalledWith(replacement);
});

it('leaves scripted harvestables to the live entity renderer, and says where flames stand and may go out', async () => {
  const surface = {
    addMapObjects: vi.fn(),
    removeMapObject: vi.fn(),
    removeGroundWave: vi.fn(),
    awaitFlames: vi.fn(),
  };
  const factory = vi.fn(sprite);
  bindScriptLandscapes(
    {
      landscapeEdits: () =>
        Promise.resolve({
          revision: 1,
          removed: [],
          tints: new Uint32Array(0),
          tintColumns: 0,
          added: [{ id: 10, typeId: 7, hx: 2, hy: 2, level: 1, resourceBacked: true }],
        }),
    },
    surface,
    new Map([
      [0, { ...sprite(), x: 10, y: 60, lift: 20, burns: true }],
      [1, sprite()],
    ]),
    { spriteFor: factory, flames: FLAMES },
    new Map(),
  );
  await landed();
  expect(surface.awaitFlames).toHaveBeenCalledWith([...FLAMES, { x: 10, y: 40 }]);
  expect(factory).not.toHaveBeenCalled();
  expect(surface.addMapObjects).not.toHaveBeenCalled();
});
