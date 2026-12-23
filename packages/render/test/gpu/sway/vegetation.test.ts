import { FOG_STATE } from '@open-northland/sim';
import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { WIDE } from '../map-objects/support.js';

const frame = { x: 0, y: 0, width: 8, height: 8, offsetX: -4, offsetY: -7 };
const TREE_SWAY = 0.01;
const tree: MapObjectSprite = {
  x: 20,
  y: 40,
  source: Texture.WHITE.source,
  frames: [frame],
  scale: 0.5,
  decor: false,
  phase: 0,
  sway: TREE_SWAY,
};

describe('own vegetation breeze', () => {
  it('moves the crown, fixes the root and freezes under fog', () => {
    const container = new Container();
    const layer = new MapObjectLayer(container, new TextureCache());
    layer.set([tree]);
    layer.update(WIDE, 0, () => FOG_STATE.VISIBLE);
    const sprite = container.children[0];
    if (!(sprite instanceof Sprite)) throw new Error('Missing tree');
    const firstX = sprite.x;
    layer.update(WIDE, 20, () => FOG_STATE.VISIBLE);
    expect(sprite.x).not.toBe(firstX);
    sprite.updateLocalTransform();
    const root = sprite.localTransform.apply({ x: 4, y: 7 });
    expect(root.x).toBeCloseTo(tree.x, 10);
    expect(root.y).toBeCloseTo(tree.y, 10);
    expect(sprite.localTransform.d).toBeCloseTo(tree.scale, 10);
    layer.update(WIDE, 21, () => FOG_STATE.EXPLORED);
    const frozenX = sprite.x;
    layer.update(WIDE, 60, () => FOG_STATE.EXPLORED);
    expect(sprite.x).toBe(frozenX);
    layer.destroy();
  });

  it('sways art shipped still only while environment motion is on', () => {
    const { sway: _authored, ...still } = tree;
    const container = new Container();
    const layer = new MapObjectLayer(container, new TextureCache());
    layer.set([{ ...still, environmentSway: TREE_SWAY }]);
    layer.update(WIDE, 20, undefined, undefined, 20);
    const sprite = container.children[0];
    if (!(sprite instanceof Sprite)) throw new Error('Missing tree');
    const restX = tree.x + frame.offsetX * tree.scale;
    expect(sprite.x).toBe(restX);
    expect(sprite.skew.x).toBe(0);
    layer.setEnvironmentMotion(true);
    layer.update(WIDE, 20, undefined, undefined, 20);
    expect(sprite.x).not.toBe(restX);
    layer.setEnvironmentMotion(false);
    layer.update(WIDE, 20, undefined, undefined, 20);
    expect(sprite.x).toBe(restX);
    expect(sprite.skew.x).toBe(0);
    layer.destroy();
  });
});
