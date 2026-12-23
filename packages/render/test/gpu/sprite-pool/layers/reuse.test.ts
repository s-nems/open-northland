import type { TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { DrawItem, SpriteAtlas, SpriteLayer, SpriteSheet } from '../../../../src/index.js';
import { resolveLayers } from '../../../../src/index.js';
import { lookBinding } from '../../../support/fixtures.js';

/** The pool resolves every drawn entity every frame, so a refill must reuse its list and records. */

const source = {} as TextureSource;
const shadowSource = {} as TextureSource;
const WALK_BOB = 3;
const UNSHADOWED_BOB = 4;
const HEAD_BOB = 3;
const BODY_TOP = -30;
const frameAt = (offsetY: number, height = 30) => ({ x: 0, y: 0, width: 10, height, offsetX: -5, offsetY });
const bodyAtlas: SpriteAtlas = {
  width: 64,
  height: 64,
  frames: new Map([
    [WALK_BOB, frameAt(BODY_TOP)],
    [UNSHADOWED_BOB, frameAt(BODY_TOP)],
  ]),
};
const shadowAtlas: SpriteAtlas = { width: 64, height: 64, frames: new Map([[WALK_BOB, frameAt(-10, 10)]]) };
const head: SpriteLayer = {
  source,
  atlas: { width: 64, height: 64, frames: new Map([[HEAD_BOB, frameAt(-38, 12)]]) },
};

const sheet: SpriteSheet = {
  source,
  atlas: { width: 0, height: 0, frames: new Map() },
  bindings: { settler: 1, resource: 1, building: 1 },
  characters: {
    byJob: {},
    default: {
      body: { source, atlas: bodyAtlas, shadow: { source: shadowSource, atlas: shadowAtlas } },
      heads: [head],
      binding: { idle: WALK_BOB },
    },
  },
};
const settler: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, state: 'idle' };

describe('layer reuse across frames', () => {
  it('rebuilds a remembered record when an input that shaped it differs', () => {
    // The same atlas frames at two art scales.
    const scaled = resolveLayers({ ...sheet, kindScales: { settler: 2 } }, settler, 0) ?? [];
    const native = resolveLayers(sheet, settler, 0) ?? [];
    expect(scaled.map((l) => l.scale)).toEqual([2, 2, 2, 2, 2]);
    expect(native.map((l) => l.scale)).toEqual([1, 1, 1, 1, 1]);
  });

  it('rebuilds a remembered record for the same frame under another atlas size or shadow source', () => {
    const building: DrawItem = { kind: 'building', ref: 1, x: 0, y: 0, depth: 0, typeId: 13 };
    const houses = (atlasWidth: number, silhouetteSource: TextureSource): SpriteSheet => ({
      source,
      atlas: { width: 0, height: 0, frames: new Map() },
      bindings: {
        settler: 1,
        resource: 1,
        building: lookBinding({}, { default: { layer: 'houses', bob: WALK_BOB } }),
      },
      families: {
        houses: {
          source,
          atlas: { ...bodyAtlas, width: atlasWidth },
          shadow: { source: silhouetteSource, atlas: shadowAtlas },
        },
      },
    });
    // The shadow and the body; the ground overlays around them are the body frame's too.
    const read = (sheetUnder: SpriteSheet) =>
      (resolveLayers(sheetUnder, building, 0) ?? [])
        .filter((l) => l.groundFoot === undefined || l.groundFoot === 'body')
        .map((l) => [l.source === shadowSource, l.atlasW]);
    const otherShadowSource = {} as TextureSource;
    // One body frame object and one silhouette frame object behind both sheets.
    expect(read(houses(64, shadowSource))).toEqual([
      [true, undefined],
      [false, 64],
    ]);
    expect(read(houses(128, otherShadowSource))).toEqual([
      [false, undefined],
      [false, 128],
    ]);
  });
});
