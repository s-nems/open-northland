import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { DrawItem } from '../../../../src/data/scene/index.js';
import { createPooled } from '../../../../src/gpu/sprite-pool/pooled-entity.js';
import { presentEntity } from '../../../../src/gpu/sprite-pool/presentation/present-entity.js';
import type { PoolFrame } from '../../../../src/gpu/sprite-pool/sprite-pool.js';
import type { SpriteSheet } from '../../../../src/gpu/textures/sprite-sheet.js';
import { snapshotOf } from '../../../support/fixtures.js';

const body = {
  source: Texture.WHITE.source,
  atlas: {
    width: 1,
    height: 1,
    frames: new Map([[0, { x: 0, y: 0, width: 1, height: 1, offsetX: 0, offsetY: 0 }]]),
  },
};
const original = { body, binding: { idle: 0, moving: 0 } };
const sheet: SpriteSheet = {
  ...body,
  bindings: { settler: 0, building: 0, resource: 0, fish: { layer: 'fish', bobs: [0], ticksPerFrame: 1 } },
  families: { fish: body },
  characters: { default: original, byJob: {}, animals: { tribes: new Set([8]), byTribe: { 8: original } } },
};
const frame: PoolFrame = {
  snapshot: snapshotOf([]),
  viewport: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  tick: 10,
  camera: { offsetX: 0, offsetY: 0 },
  screenW: 100,
  screenH: 100,
  elevation: { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 },
  alpha: 0.25,
};
const walker: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 20, depth: 0, state: 'moving' };

describe('environment animation setting', () => {
  for (const tribe of [0, 8]) {
    it(`keeps an original ${tribe === 8 ? 'animal' : 'human'} on its tick anchor with the setting on or off`, () => {
      for (const environmentMotion of [false, true]) {
        const pe = createPooled('settler', undefined);
        presentEntity(pe, { ...walker, tribe }, { ...frame, environmentMotion }, sheet);
        const moved = { ...walker, tribe, x: 12 };
        presentEntity(pe, moved, { ...frame, tick: 11, environmentMotion }, sheet);
        expect(pe.container.x).toBe(12);
        presentEntity(pe, moved, { ...frame, tick: 11, alpha: 0.75, environmentMotion }, sheet);
        expect(pe.container.x).toBe(12);
        presentEntity(
          pe,
          { ...moved, state: 'acting', x: 16, atomicId: 25, elapsed: 1 },
          { ...frame, tick: 12, environmentMotion },
          sheet,
        );
        expect(pe.container.x).toBe(16);
        presentEntity(pe, { ...moved, x: 500 }, { ...frame, tick: 13, environmentMotion }, sheet);
        expect(pe.container.x).toBe(500);
        pe.motion.tick = -1; // the pool's existing cull/re-entry reset
        presentEntity(pe, { ...moved, x: 550 }, { ...frame, tick: 14, environmentMotion }, sheet);
        expect(pe.container.x).toBe(550);
        pe.container.destroy();
      }
    });
  }

  it('keeps remembered and frozen anchors still between ticks', () => {
    for (const held of [{ ghost: true }, { frozen: true }]) {
      const pe = createPooled('settler', undefined);
      presentEntity(pe, walker, { ...frame, environmentMotion: true }, sheet);
      const item = { ...walker, x: 12, ...held };
      presentEntity(pe, item, { ...frame, tick: 11, environmentMotion: true }, sheet);
      expect(pe.container.x).toBe(12);
      presentEntity(pe, item, { ...frame, tick: 11, alpha: 0.75, environmentMotion: true }, sheet);
      expect(pe.container.x).toBe(12);
      pe.container.destroy();
    }
  });

  it('paces uphill and downhill gaits by ground travel while drawing on the slope', () => {
    const flat = createPooled('settler', undefined);
    const hill = createPooled('settler', undefined);
    for (let tick = 0; tick <= 12; tick++) {
      const item = { ...walker, y: 20 + tick * 2 };
      // On the uphill half the projected feet stay level despite real north/south travel.
      const lift = tick <= 6 ? tick * 2 : (12 - tick) * 2;
      presentEntity(flat, item, { ...frame, tick }, sheet);
      presentEntity(hill, { ...item, lift }, { ...frame, tick }, sheet);
      expect(hill.motion.gaitPhase).toBeCloseTo(flat.motion.gaitPhase);
      expect(hill.motion.stillTicks).toBe(0);
      expect(hill.container.y).toBe(item.y - lift);
    }
    flat.container.destroy();
    hill.container.destroy();
  });
});
