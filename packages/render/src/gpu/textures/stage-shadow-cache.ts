import { SHADOW_ALPHA } from '@open-northland/formats/atlas/bake';
import { CanvasSource, Rectangle, Texture, type TextureSource } from 'pixi.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import { markMagnifiedTexture, markShadowTexture } from '../pixel-art/registry.js';
import { readable2dContext } from './drawable-resource.js';
import { RecolouredPageSource } from './recoloured-pages.js';
import { evictOldBakes, quantisedThreshold, type RevealBake } from './reveal-bakes.js';
import { MAX_PIXELS_PER_FRAME, SHADOW_BLUR_KERNEL, SHADOW_BLUR_PADDING } from './soft-shadow-cache.js';
import { SoftStageCoverage } from './soft-stage-coverage.js';

/** Bytes per texel of an indexed page box, and where its coverage sits. */
const INDEX_COVERAGE_BYTES = 2;
const COVERAGE_BYTE = 1;
const RGBA = 4;
const ALPHA = 3;
/** Keeps the softened bakes of a frame apart from its hard ones in one threshold map. */
const SOFT_KEY = 1 << 9;
/** Softened coverages kept between steps, least recently used out first: a few large sites rising at
 *  once. A dropped one is rebuilt at the cost of one blur. */
const SOFT_COVERAGE_BUDGET_BYTES = 4 * 1024 * 1024;
/** Kernel taps one budgeted frame may soften: as many as the soft silhouettes' own ceiling, a row and a
 *  column pass over its pixels. */
const SOFT_TAPS_PER_FRAME = MAX_PIXELS_PER_FRAME * SHADOW_BLUR_KERNEL.length * 2;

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
  private readonly coverages = new Map<AtlasFrame, SoftStageCoverage>();
  private coverageBytes = 0;
  /** The per-frame ceiling binds only a frame its owner opens as budgeted, as the soft silhouettes'. */
  private budgeted = false;
  private frameTaps = 0;
  private deferred = false;
  /** Soft bakes a spent budget turned away, ever, each drawn hard meanwhile. */
  deferrals = 0;

  /** Whether the frame just drawn turned a soft bake away. */
  get deferredBakes(): boolean {
    return this.deferred;
  }

  beginFrame(budgeted: boolean): void {
    this.budgeted = budgeted;
    this.frameTaps = 0;
    this.deferred = false;
  }

  /** Null where the page holds no palette indices to read the thresholds from, or nothing can bake. */
  get(
    page: TextureSource,
    frame: AtlasFrame,
    threshold: number,
    soft: boolean,
    frameStamp: number,
  ): Texture | null {
    if (!(page instanceof RecolouredPageSource) || frame.width <= 0 || frame.height <= 0) return null;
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
      if (!soft) cached.texture.source.scaleMode = page.scaleMode;
      return cached.texture;
    }
    let texture: Texture | null;
    if (soft) {
      const taps =
        this.coverages.get(frame)?.costTo(q) ?? SoftStageCoverage.firstCost(frame.width, frame.height);
      if (this.budgeted && this.frameTaps > 0 && this.frameTaps + taps > SOFT_TAPS_PER_FRAME) {
        this.deferred = true;
        this.deferrals++;
        return this.get(page, frame, threshold, false, frameStamp);
      }
      this.frameTaps += taps;
      texture = bakeSoft(this.coverageOf(page, frame), frame, q);
    } else {
      texture = bakeHard(page, frame, q);
    }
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
    this.coverages.clear();
    this.coverageBytes = 0;
  }

  private coverageOf(page: RecolouredPageSource, frame: AtlasFrame): SoftStageCoverage {
    let coverage = this.coverages.get(frame);
    if (coverage !== undefined) {
      this.coverages.delete(frame);
      this.coverages.set(frame, coverage);
      return coverage;
    }
    coverage = new SoftStageCoverage(
      page.readBox(frame.x, frame.y, frame.width, frame.height),
      frame.width,
      frame.height,
    );
    this.coverages.set(frame, coverage);
    this.coverageBytes += coverage.bytes;
    for (const [kept, old] of this.coverages) {
      if (this.coverageBytes <= SOFT_COVERAGE_BUDGET_BYTES || kept === frame) break;
      this.coverages.delete(kept);
      this.coverageBytes -= old.bytes;
    }
    return coverage;
  }
}

/** The frame softened at `threshold`, grown by the blur's padding and placed by a negative trim as the
 *  soft silhouettes are. */
function bakeSoft(coverage: SoftStageCoverage, frame: AtlasFrame, threshold: number): Texture | null {
  const ctx = readable2dContext(coverage.width, coverage.height);
  if (ctx === null) return null;
  const image = ctx.createImageData(coverage.width, coverage.height);
  coverage.write(threshold, image.data);
  ctx.putImageData(image, 0, 0);
  const texture = new Texture({
    source: new CanvasSource({ resource: ctx.canvas }),
    frame: new Rectangle(0, 0, coverage.width, coverage.height),
    orig: new Rectangle(0, 0, frame.width, frame.height),
    trim: new Rectangle(-SHADOW_BLUR_PADDING, -SHADOW_BLUR_PADDING, coverage.width, coverage.height),
  });
  markShadowTexture(texture);
  return texture;
}

/** The frame's texels whose byte is `<= threshold` as shadow, on a canvas of its own. */
function bakeHard(page: RecolouredPageSource, frame: AtlasFrame, threshold: number): Texture | null {
  const ctx = readable2dContext(frame.width, frame.height);
  if (ctx === null) return null;
  const texels = page.readBox(frame.x, frame.y, frame.width, frame.height);
  const image = ctx.createImageData(frame.width, frame.height);
  for (let i = 0; i < frame.width * frame.height; i++) {
    const t = i * INDEX_COVERAGE_BYTES;
    if ((texels[t + COVERAGE_BYTE] ?? 0) === 0 || (texels[t] ?? 0) > threshold) continue;
    image.data[i * RGBA + ALPHA] = SHADOW_ALPHA;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new Texture({
    source: new CanvasSource({ resource: ctx.canvas, scaleMode: page.scaleMode }),
  });
  markMagnifiedTexture(texture, page);
  markShadowTexture(texture);
  return texture;
}
