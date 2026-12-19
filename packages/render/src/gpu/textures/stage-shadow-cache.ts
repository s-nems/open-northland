import { SHADOW_ALPHA } from '@open-northland/formats/atlas/bake';
import { CanvasSource, Rectangle, Texture, type TextureSource } from 'pixi.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import { markMagnifiedTexture, markShadowTexture } from '../pixel-art/registry.js';
import { readable2dContext } from './drawable-resource.js';
import { RecolouredPageSource } from './recoloured-pages.js';
import { evictOldBakes, quantisedThreshold, type RevealBake } from './reveal-bakes.js';
import { SHADOW_BLUR_PADDING, softenShadowAlpha } from './soft-shadow-cache.js';

/** Bytes per texel of an indexed page box, and where its coverage sits. */
const INDEX_COVERAGE_BYTES = 2;
const COVERAGE_BYTE = 1;
const RGBA = 4;
const ALPHA = 3;
/** Keeps the softened bakes of a frame apart from its hard ones in one threshold map. */
const SOFT_KEY = 1 << 9;

/**
 * Construction-stage shadows at a build-progress threshold. A stage's shadow bob is an 8-bit frame of
 * the stage's own indexed page whose bytes are thresholds, not colours (original behavior): a pixel
 * darkens the ground once the stage's progress reaches its byte. The bytes rise from the walls' foot
 * outward, so the shadow lengthens as the walls go up. It darkens as the `_s` silhouettes do, black at
 * their alpha and softened like them while soft shadows are on, so the finished building's silhouette
 * takes over in the same tone.
 */
export class StageShadowCache {
  private readonly bakes = new Map<AtlasFrame, Map<number, RevealBake>>();

  /** Null where the page holds no palette indices to read the thresholds from, or nothing can bake. */
  get(
    page: TextureSource,
    frame: AtlasFrame,
    threshold: number,
    soft: boolean,
    frameStamp: number,
  ): Texture | null {
    if (!(page instanceof RecolouredPageSource)) return null;
    const q = quantisedThreshold(threshold);
    const key = soft ? q + SOFT_KEY : q;
    let byThreshold = this.bakes.get(frame);
    if (byThreshold === undefined) {
      byThreshold = new Map();
      this.bakes.set(frame, byThreshold);
    }
    const cached = byThreshold.get(key);
    if (cached !== undefined) {
      cached.stamp = frameStamp;
      return cached.texture;
    }
    const texture = bakeStageShadow(page, frame, q, soft);
    if (texture === null) return null;
    byThreshold.set(key, { texture, stamp: frameStamp });
    evictOldBakes(byThreshold, frameStamp);
    return texture;
  }

  clear(): void {
    for (const byThreshold of this.bakes.values()) {
      for (const bake of byThreshold.values()) bake.texture.destroy(true);
    }
    this.bakes.clear();
  }
}

/** The frame's texels whose byte is `<= threshold` as shadow, on a canvas of its own. A soft bake grows
 *  by the blur's padding, placed by a negative trim as the soft silhouettes are. */
function bakeStageShadow(
  page: RecolouredPageSource,
  frame: AtlasFrame,
  threshold: number,
  soft: boolean,
): Texture | null {
  if (frame.width <= 0 || frame.height <= 0) return null;
  const pad = soft ? SHADOW_BLUR_PADDING : 0;
  const width = frame.width + pad * 2;
  const height = frame.height + pad * 2;
  const ctx = readable2dContext(width, height);
  if (ctx === null) return null;
  const texels = page.readBox(frame.x, frame.y, frame.width, frame.height);
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const t = (y * frame.width + x) * INDEX_COVERAGE_BYTES;
      if ((texels[t + COVERAGE_BYTE] ?? 0) === 0 || (texels[t] ?? 0) > threshold) continue;
      image.data[((y + pad) * width + x + pad) * RGBA + ALPHA] = SHADOW_ALPHA;
    }
  }
  if (soft) softenShadowAlpha(image.data, width, height);
  ctx.putImageData(image, 0, 0);
  if (!soft) {
    const texture = new Texture({
      source: new CanvasSource({ resource: ctx.canvas, scaleMode: page.scaleMode }),
    });
    markMagnifiedTexture(texture, page);
    markShadowTexture(texture);
    return texture;
  }
  const texture = new Texture({
    source: new CanvasSource({ resource: ctx.canvas }),
    frame: new Rectangle(0, 0, width, height),
    orig: new Rectangle(0, 0, frame.width, frame.height),
    trim: new Rectangle(-pad, -pad, width, height),
  });
  markShadowTexture(texture);
  return texture;
}
