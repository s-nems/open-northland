import { Texture } from 'pixi.js';
import { expect, it } from 'vitest';
import { OutlineSprite, SelectionSprite } from '../../../src/gpu/selection/sprite-effect.js';
import { createPooled } from '../../../src/gpu/sprite-pool/pooled-entity.js';
import { SelectionEffects } from '../../../src/gpu/sprite-pool/selection-effects.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { SELECTION_GHOST_OUTLINE } from '../../../src/gpu/world-batch/shader.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

it('outlines the visible body, excludes shadows, and releases the outline when the style changes', () => {
  const textures = new TextureCache();
  const effects = new SelectionEffects(textures);
  const pe = createPooled('building', undefined);
  if (pe.paletted) throw new Error('Expected a plain building');
  const body = new SelectionSprite(Texture.WHITE);
  body.position.set(12, -30);
  body.scale.set(2);
  const shadow = new SelectionSprite(Texture.WHITE);
  pe.sprites.push(shadow, body);
  pe.pickExempt.push(true, false);
  pe.container.addChild(shadow, body);
  effects.update(pe, 'outline', 1, 0);
  const outline = pe.container.children[0];
  // One quad per pass over the one visible body, the dark keyline under the ivory core.
  expect(outline?.children).toHaveLength(2);
  const dark = outline?.children[0];
  const ivory = outline?.children[1];
  if (!(dark instanceof OutlineSprite) || !(ivory instanceof OutlineSprite))
    throw new Error('Missing outline');
  expect(dark.tint).toBe(0x14211b);
  expect(ivory.tint).toBe(0xf2e8c9);
  expect(dark.bodyTexture).toBe(Texture.WHITE);
  // A body texel spans 2 units, so a reach of 2 grows the quad by one texel on every side.
  expect([dark.texture.frame.x, dark.texture.frame.width]).toEqual([-1, 3]);
  expect(dark.position.x).toBeCloseTo(10);
  expect(dark.position.y).toBeCloseTo(-32);
  expect(dark.scale.x).toBe(2);
  expect(Array.from(dark.reachUv, (v) => v + 0)).toEqual([1, 0, 0, 1]);
  expect(Array.from(ivory.reachUv, (v) => v + 0)).toEqual([0.625, 0, 0, 0.625]);
  effects.update(pe, 'outline', 2, 0);
  expect(pe.container.children[0]).toBe(outline);
  expect(Array.from(dark.reachUv, (v) => v + 0)).toEqual([0.5, 0, 0, 0.5]);
  // Hidden for an inset by alpha, so the band's structure (and its instructions) stays as it was.
  effects.setVisible(false);
  expect(outline?.visible).toBe(true);
  expect(outline?.alpha).toBe(0);
  effects.setVisible(true);
  expect(outline?.alpha).toBe(1);
  effects.update(pe, 'pulse', 2, 0.45);
  expect(outline?.destroyed).toBe(true);
  expect(shadow.selectionEffect).toBe(0);
  expect(body.selectionEffect).toBeCloseTo(0.095);
  effects.setVisible(false);
  expect(body.selectionEffect).toBe(0);
  effects.setVisible(true);
  expect(body.selectionEffect).toBeCloseTo(0.095);
  effects.update(pe, 'pulse', 2, 1.35);
  expect(body.selectionEffect).toBeCloseTo(0.045);
  effects.clear(pe);
  expect(body.selectionEffect).toBe(0);
  expect(pe.container.children).toEqual([shadow, body]);
  pe.container.destroy({ children: true });
  textures.clear();
});

it("traces a site's finished body alone, as a ring with its inside clear", () => {
  const textures = new TextureCache();
  const effects = new SelectionEffects(textures);
  const pe = createPooled('building', undefined);
  if (pe.paletted) throw new Error('Expected a plain building');
  const finished = new SelectionSprite(Texture.WHITE);
  finished.alpha = 0;
  const stage = new SelectionSprite(Texture.WHITE);
  pe.sprites.push(finished, stage);
  pe.pickExempt.push(false, false);
  const layer = {
    source: Texture.WHITE.source,
    frame: { x: 0, y: 0, width: 1, height: 1, offsetX: 0, offsetY: 0 },
    scale: 1,
  };
  pe.slotLayers.push({ ...layer, alpha: 0, outlineOnly: true, boundsExempt: true }, layer);
  pe.container.addChild(finished, stage);
  effects.update(pe, 'outline', 1, 0);
  const quads = (pe.container.children[0]?.children ?? []) as OutlineSprite[];
  // One quad per pass, each over the finished body; the rising stage gets none.
  expect(quads).toHaveLength(2);
  expect(quads.map((quad) => [quad.alpha, quad.selectionEffect])).toEqual([
    [1, SELECTION_GHOST_OUTLINE],
    [1, SELECTION_GHOST_OUTLINE],
  ]);
  pe.container.destroy({ children: true });
  textures.clear();
});

useHeadlessShaderContext();

/** An outline colour other than the default ivory, as a flagged pick draws. */
const FLAGGED = 0xe0a030;

it('lays a static outline again only once the body is bound anew, the zoom moves or the band changes', () => {
  const textures = new TextureCache();
  const effects = new SelectionEffects(textures);
  const pe = createPooled('building', undefined);
  if (pe.paletted) throw new Error('Expected a plain building');
  const body = new SelectionSprite(Texture.WHITE);
  pe.sprites.push(body);
  pe.pickExempt.push(false);
  pe.container.addChild(body);
  const laidX = (): number => {
    const quad = pe.container.children[0]?.children[0];
    if (!(quad instanceof OutlineSprite)) throw new Error('Missing outline');
    return quad.position.x;
  };
  effects.update(pe, 'outline', 1, 0, undefined, undefined, undefined, undefined, pe.bindSerial);
  const first = laidX();
  body.position.x += 5;
  effects.update(pe, 'outline', 1, 0.5, undefined, undefined, undefined, undefined, pe.bindSerial);
  expect(laidX()).toBe(first);
  pe.bindSerial++;
  effects.update(pe, 'outline', 1, 0.5, undefined, undefined, undefined, undefined, pe.bindSerial);
  expect(laidX()).toBeCloseTo(first + 5);
  body.position.x += 5;
  effects.update(pe, 'outline', 2, 0.5, undefined, undefined, undefined, undefined, pe.bindSerial);
  const atZoom = laidX();
  expect(atZoom).not.toBeCloseTo(first + 5);
  body.position.x += 5;
  effects.update(pe, 'outline', 2, 0.5, FLAGGED, undefined, undefined, undefined, pe.bindSerial);
  const recoloured = laidX();
  expect(recoloured).not.toBeCloseTo(atZoom);
  body.position.x += 5;
  // A pick target's mark lift widens the band.
  effects.update(pe, 'outline', 2, 0.5, FLAGGED, undefined, 0, undefined, pe.bindSerial);
  expect(laidX()).not.toBeCloseTo(recoloured);
  effects.clear(pe);
  pe.container.destroy({ children: true });
  textures.clear();
});
