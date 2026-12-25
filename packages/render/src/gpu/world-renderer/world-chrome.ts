import { type Container, Sprite, Texture, type TextureSource } from 'pixi.js';
import { isPixelArtSource } from '../pixel-art/registry.js';
import { setPageSampling } from '../textures/page-sampling.js';
import type { TextureCache } from '../textures/texture-cache.js';
import { makeVignetteSprite } from './post-fx.js';

/** The chrome is screen-space, not world content: it neither rides the camera transform nor reads the
 *  snapshot. */

/**
 * The paused-game multiply wash. The original's observed pause treatment is a neutral 50% darken; this
 * warmer brown is a deliberate deviation.
 */
const PAUSE_WASH_TINT = 0xc9a87c;

export class WorldChrome {
  private readonly pauseWash = new Sprite(Texture.WHITE);
  private readonly vignette: Sprite | null;
  /** Atlas pages currently flipped to linear minification. */
  private readonly linearPages = new Set<TextureSource>();

  constructor(
    private readonly textures: TextureCache,
    postFx: boolean,
    private readonly spriteSmoothing = true,
  ) {
    this.vignette = postFx ? makeVignetteSprite() : null;
    this.pauseWash.tint = PAUSE_WASH_TINT;
    this.pauseWash.blendMode = 'multiply';
    this.pauseWash.visible = false;
  }

  /**
   * Mount the chrome quads on `parent`. Child order is the z-order and nothing sorts here, so the caller
   * must invoke this after adding the world layer and before adding the HUD.
   */
  attach(parent: Container): void {
    if (this.vignette !== null) parent.addChild(this.vignette);
    parent.addChild(this.pauseWash);
  }

  /** The screen quads, which a picture of the world leaves out. */
  quads(): readonly Sprite[] {
    return this.vignette === null ? [this.pauseWash] : [this.vignette, this.pauseWash];
  }

  setPaused(paused: boolean): void {
    this.pauseWash.visible = paused;
  }

  /** The quads are screen-sized, so this runs per drawn frame. */
  resize(width: number, height: number): void {
    if (this.pauseWash.visible) {
      this.pauseWash.width = width;
      this.pauseWash.height = height;
    }
    if (this.vignette !== null) {
      this.vignette.width = width;
      this.vignette.height = height;
    }
  }

  /**
   * Match the sprite atlases' sampling to the zoom and to the art filter. Below scale 1 nearest sampling
   * drops texels and the zoomed-out bobs sparkle while panning, so sprite smoothing flips the
   * texture-cache pages to linear; at scale ≥ 1 exactly the flipped set restores to nearest, keeping
   * magnified pixel art crisp. `enhanced` holds the original's own pages linear at every zoom, since the
   * filter reconstructs from them.
   *
   * Known limit: the portrait inset re-renders the world magnified in the same frame, so while zoomed out
   * its cutout samples the flipped pages linear and slightly soft. A per-render flip would touch every
   * page twice a frame.
   */
  applyWorldSampling(scale: number, enhanced = false): void {
    const minifying = this.spriteSmoothing && scale < 1;
    if (!minifying && !enhanced) {
      if (this.linearPages.size === 0) return;
      for (const source of this.linearPages) setPageSampling(source, 'nearest');
      this.linearPages.clear();
      this.textures.pageSamplingChanged();
      return;
    }
    const flipped = this.linearPages.size;
    // Sprite smoothing claims every page it finds nearest, but only while minifying. The art filter
    // claims the original's pixel-art pages at any zoom and nothing else, so own art keeps the sampling
    // its loader chose from the sprite-smoothing setting.
    const claimed = (source: TextureSource): boolean => minifying || (enhanced && isPixelArtSource(source));
    for (const pages of [this.textures.pageSources(), this.textures.recolouredPageSources()]) {
      for (const source of pages) {
        if (this.linearPages.has(source) || !claimed(source)) continue;
        if (source.scaleMode !== 'nearest') continue; // a page someone loaded linear stays theirs
        setPageSampling(source, 'linear');
        this.linearPages.add(source);
      }
    }
    // A page one condition claimed and neither still wants goes back, rather than waiting for both off.
    let restored = false;
    for (const source of this.linearPages) {
      if (claimed(source)) continue;
      setPageSampling(source, 'nearest');
      this.linearPages.delete(source);
      restored = true;
    }
    if (restored || this.linearPages.size !== flipped) this.textures.pageSamplingChanged();
  }

  /** Destroy the chrome quads and hand the app-owned atlas pages back at the sampling they were lent at.
   *  A page left linear would be skipped by the next renderer's toggle (it only claims pages it finds
   *  nearest) and stay soft. */
  destroy(): void {
    this.vignette?.destroy(true); // owns its baked gradient texture
    this.pauseWash.destroy(); // the shared Texture.WHITE itself is left alone
    for (const source of this.linearPages) setPageSampling(source, 'nearest');
    this.linearPages.clear();
  }
}
