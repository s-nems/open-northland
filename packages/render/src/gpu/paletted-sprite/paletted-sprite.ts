import { Mesh, type MeshGeometry, type Shader, type TextureSource } from 'pixi.js';
import { clamp } from '../../data/math.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import type { ClothWind } from '../sway/cloth-wind.js';
import {
  createPalettedGeometry,
  createPalettedShader,
  PALETTED_SAMPLING_MODES,
  type PalettedSampling,
  type PalettedUniforms,
  UNCLIPPED_ROW,
} from './shader.js';

const WHITE = 0xffffff;

/**
 * GUI transparent-key mode for a {@link PalettedSprite}. `'off'` draws straight; `'magenta'` keys only the
 * index-0 sentinel; `'full'` also keys the whole near-black background band (panel/window backdrops);
 * `'round'` keys magenta and hard-clips everything outside the inscribed disc regardless of colour, so a
 * round order button drops its square frame and corners with its engraved glyph intact. A `'round'` sprite
 * must be supersampled - the hard clip aliases the disc edge if drawn straight to screen.
 */
export type GuiColorKey = 'off' | 'magenta' | 'full' | 'round';

/** Turn the quad's corners `radians` clockwise (screen y down) about `(pivotX, pivotY)`. */
function tiltCorners(corners: Float32Array, pivotX: number, pivotY: number, radians: number): void {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  for (let i = 0; i < corners.length; i += 2) {
    const dx = (corners[i] ?? 0) - pivotX;
    const dy = (corners[i + 1] ?? 0) - pivotY;
    corners[i] = pivotX + dx * cos - dy * sin;
    corners[i + 1] = pivotY + dx * sin + dy * cos;
  }
}

/**
 * A feet-anchored sprite whose colour is a per-player palette lookup rather than a baked texture: the
 * indexed atlas holds a palette index in red and coverage in green, and each index is read through the
 * `256 × N` LUT row chosen by {@link PalettedSprite.player}. Team colour is a palette-band remap, not a
 * whole-sprite tint, and one indexed atlas plus one LUT draw all N player colours.
 *
 * It is a custom-shader {@link Mesh}, which bypasses batching (one draw call each). World characters draw
 * as batched `PalettedQuad`s instead; this mesh stays for what the world batch shader lacks: a ship's
 * roll and sail wind, and the GUI's colour keys.
 *
 * Positioning is manual, in screen space via {@link place}: Pixi does not wire its transform uniform
 * blocks into a custom `Shader.from` program, so the mesh cannot ride the scene-graph transform.
 */
export class PalettedSprite extends Mesh<MeshGeometry, Shader> {
  private readonly positions = new Float32Array(8);
  private readonly texUvs = new Float32Array(8);
  private readonly paletteShader: Shader;
  private readonly vars: PalettedUniforms;
  /** The (source, frame, atlas size) the quad buffers were last built for - {@link setFrame} skips the
   *  rebuild and GPU re-upload when they are unchanged. */
  private lastSource?: TextureSource;
  private lastFrame?: AtlasFrame;
  private lastAtlasW = -1;
  private lastAtlasH = -1;
  private lastTint = WHITE;
  /** The layer's art scale (native px → design px) last placed with, kept so the mesh can be re-placed for
   *  an alternate camera without re-resolving its layer. Set by the pool right after {@link place}. */
  artScale = 1;
  /** The layer's offset from the feet anchor in world px (a ship's heave), retained like {@link artScale}. */
  artDx = 0;
  artDy = 0;

  /**
   * @param lut the `256 × colours` palette LUT (nearest-sampled), shared across every PalettedSprite.
   * @param colours the LUT's row count - its pixel height.
   */
  constructor(lut: TextureSource, colours: number) {
    const shader = createPalettedShader(lut, colours);
    super({ geometry: createPalettedGeometry(), shader });
    this.paletteShader = shader;
    this.vars = shader.resources.vars as PalettedUniforms;
  }

  /** The player-colour row (0-based) this sprite reads from the LUT. Clamped to the LUT's row count,
   *  because the shader has no bounds check of its own. */
  set player(row: number) {
    const rows = this.vars.uniforms.uLutSize[1] ?? 1;
    this.vars.uniforms.uPlacement[3] = clamp(row, 0, rows - 1);
    this.vars.update();
  }
  get player(): number {
    return this.vars.uniforms.uPlacement[3] ?? 0;
  }

  /** Defaults to `'off'`: world and character sprites never touch the keyed colours. */
  set colorKey(mode: GuiColorKey) {
    const u = this.vars.uniforms.uColorKey;
    u[0] = mode === 'off' ? 0 : 1; // magenta key: on for 'magenta' + 'full' + 'round'
    u[1] = mode === 'full' ? 1 : mode === 'round' ? 2 : 0; // near-black mode: 0 off, 1 full band, 2 round disc-clip
    this.vars.update();
  }
  get colorKey(): GuiColorKey {
    const u = this.vars.uniforms.uColorKey;
    const nb = u[1] ?? 0;
    if (nb >= 1.5) return 'round';
    if (nb >= 0.5) return 'full';
    return (u[0] ?? 0) > 0.5 ? 'magenta' : 'off';
  }

  /**
   * Silhouette override (`0xRRGGBB`, or `null` = off): every pixel that survives the colour key draws this
   * flat colour instead of its LUT colour, so an offset copy stamped behind a glyph outlines it exactly.
   */
  set silhouette(color: number | null) {
    const u = this.vars.uniforms.uSilhouette;
    if (color === null) {
      u[3] = 0;
    } else {
      u[0] = ((color >> 16) & 0xff) / 255;
      u[1] = ((color >> 8) & 0xff) / 255;
      u[2] = (color & 0xff) / 255;
      u[3] = 1;
    }
    this.vars.update();
  }

  /** Lift `amount` (0..1) towards the colour of `tone`, a code from `LIFT_TONE_CODE` (0 is white). */
  setSelectionLight(amount: number, tone: number): void {
    const u = this.vars.uniforms.uSelection;
    if (u[0] === amount && u[1] === tone) return;
    u[0] = amount;
    u[1] = tone;
    this.vars.update();
  }

  /** The night's lit mask share over the mesh, 0 unlit (see `world-batch/shader.ts`'s `aNight`). */
  set nightLit(share: number) {
    const u = this.vars.uniforms.uNight;
    if (u[0] === share) return;
    u[0] = share;
    this.vars.update();
  }
  get nightLit(): number {
    return this.vars.uniforms.uNight[0] ?? 0;
  }

  /** X shift per unit of y about the feet anchor: a ship's roll. `0` draws upright. */
  set shear(shear: number) {
    const u = this.vars.uniforms.uShear;
    if (u[0] === shear) return;
    u[0] = shear;
    this.vars.update();
  }
  get shear(): number {
    return this.vars.uniforms.uShear[0] ?? 0;
  }

  /** A colour multiply (`0xRRGGBB`) over the LUT colour, the mesh's stand-in for a sprite tint; white
   *  draws straight. Not Pixi's `tint`, which a custom shader never reads. */
  set paletteTint(color: number) {
    if (color === this.lastTint) return;
    this.lastTint = color;
    const u = this.vars.uniforms.uTint;
    u[0] = ((color >> 16) & 0xff) / 255;
    u[1] = ((color >> 8) & 0xff) / 255;
    u[2] = (color & 0xff) / 255;
    this.vars.update();
  }

  /**
   * Blow wind through the frame's cloth (`gpu/sway/cloth-wind.ts`): the pixels whose palette index falls in
   * `wind.ranges` ripple by `wave`. `null` draws the frame rigid.
   */
  setClothWind(wind: ClothWind | null): void {
    const wave = this.vars.uniforms.uClothWave;
    if (wind === null) {
      if (wave[1] === 0) return;
      wave[1] = 0;
      this.vars.update();
      return;
    }
    this.vars.uniforms.uClothRanges.set(wind.ranges);
    wave[0] = wind.phase;
    wave[1] = wind.displacementPx;
    wave[2] = wind.shadeDepth;
    const freq = this.vars.uniforms.uClothFreq;
    freq[0] = wind.freqX;
    freq[1] = wind.freqY;
    this.vars.update();
  }

  /**
   * A vehicle's structural damage: `wear` (0 whole .. 1 wrecked) scorches and breaches the frame in a
   * pattern fixed by `seed`, and rows below `clipRow` (native px from the feet anchor) do not draw, the
   * waterline of a sinking hull, which rolls with `wavePhase` (radians).
   */
  setDamage(wear: number, seed: number, clipRow = UNCLIPPED_ROW, wavePhase = 0): void {
    const u = this.vars.uniforms.uDamage;
    // Against the stored single-precision values, or a fractional wear would never compare equal.
    if (
      u[0] === Math.fround(wear) &&
      u[1] === Math.fround(seed) &&
      u[2] === Math.fround(clipRow) &&
      u[3] === Math.fround(wavePhase)
    )
      return;
    u[0] = wear;
    u[1] = seed;
    u[2] = clipRow;
    u[3] = wavePhase;
    this.vars.update();
  }

  /** Show `source`'s frame, colour row, roll, tint and placement scale: a still copy of how it draws. */
  copyLook(source: PalettedSprite): void {
    if (source.lastSource === undefined || source.lastFrame === undefined) return;
    this.setFrame(source.lastSource, source.lastFrame, source.lastAtlasW, source.lastAtlasH);
    this.player = source.player;
    this.shear = source.shear;
    this.paletteTint = source.lastTint;
    this.vars.uniforms.uSampling[0] = source.vars.uniforms.uSampling[0] ?? 0;
    this.vars.uniforms.uDamage.set(source.vars.uniforms.uDamage);
    this.vars.update();
    this.artScale = source.artScale;
    this.artDx = source.artDx;
    this.artDy = source.artDy;
  }

  /** The atlas page and frame last set, for the picker's texel test. */
  get frameSource(): TextureSource | undefined {
    return this.lastSource;
  }
  get frame(): AtlasFrame | undefined {
    return this.lastFrame;
  }

  /**
   * Render upright into a bottom-up WebGL render texture (default `false` = straight-to-canvas). Flipping
   * at the source lets a panel that mixes PalettedSprites with Pixi-native content bake without the
   * whole-texture flip that only an all-PalettedSprite source allows.
   */
  set flipY(on: boolean) {
    this.vars.uniforms.uFlip[0] = on ? 1 : 0;
    this.vars.update();
  }
  get flipY(): boolean {
    return (this.vars.uniforms.uFlip[0] ?? 0) > 0.5;
  }

  /** Palette colours are resolved before any blending; the stored indices are never interpolated. */
  set sampling(mode: PalettedSampling) {
    const next = PALETTED_SAMPLING_MODES[mode];
    if (this.vars.uniforms.uSampling[0] === next) return;
    this.vars.uniforms.uSampling[0] = next;
    this.vars.update();
  }

  /**
   * Point the sprite at one atlas frame: bind the indexed atlas source and rewrite the quad to the frame's
   * native pixel size at its draw offset, with UVs into the `atlasWidth × atlasHeight` sheet. Screen
   * placement is applied separately by {@link place}.
   */
  setFrame(source: TextureSource, frame: AtlasFrame, atlasWidth: number, atlasHeight: number): void {
    this.paletteShader.resources.uTexture = source;
    // Camera zoom is applied in-shader via uPlacement, not baked into this native-pixel geometry, so a
    // re-set of the same frame is a no-op. `frame` is the atlas's stable per-bob object, so the reference
    // check is exact.
    if (
      source === this.lastSource &&
      frame === this.lastFrame &&
      atlasWidth === this.lastAtlasW &&
      atlasHeight === this.lastAtlasH
    ) {
      return;
    }
    this.lastSource = source;
    this.lastFrame = frame;
    this.lastAtlasW = atlasWidth;
    this.lastAtlasH = atlasHeight;
    const { x, y, width, height, offsetX, offsetY } = frame;
    // Local-space quad in native bob pixels, pre-offset by the frame's draw origin.
    const p = this.positions;
    p[0] = offsetX;
    p[1] = offsetY;
    p[2] = offsetX + width;
    p[3] = offsetY;
    p[4] = offsetX + width;
    p[5] = offsetY + height;
    p[6] = offsetX;
    p[7] = offsetY + height;
    if (frame.tilt !== undefined) tiltCorners(p, offsetX + width / 2, offsetY + height, frame.tilt);
    const t = this.texUvs;
    t[0] = x / atlasWidth;
    t[1] = y / atlasHeight;
    t[2] = (x + width) / atlasWidth;
    t[3] = y / atlasHeight;
    t[4] = (x + width) / atlasWidth;
    t[5] = (y + height) / atlasHeight;
    t[6] = x / atlasWidth;
    t[7] = (y + height) / atlasHeight;
    // The frame's UV box (min, max) - the 'round' corner key normalizes a fragment's UV against it.
    const uv = this.vars.uniforms.uFrameUV;
    uv[0] = t[0];
    uv[1] = t[1];
    uv[2] = t[4];
    uv[3] = t[5];
    const size = this.vars.uniforms.uAtlasSize;
    size[0] = atlasWidth;
    size[1] = atlasHeight;
    const origin = this.vars.uniforms.uFrameOrigin;
    origin[0] = offsetX;
    origin[1] = offsetY;
    this.vars.update();
    const geo = this.geometry;
    geo.positions.set(this.positions);
    geo.uvs.set(this.texUvs);
    geo.getBuffer('aPosition').update();
    geo.getBuffer('aUV').update();
  }

  /**
   * `origin` is the feet anchor in screen pixels, `scale` the pixels-per-native-pixel zoom, `resWidth`/
   * `resHeight` the canvas size. The vertex shader maps `origin + scale * localPixel` straight to clip space.
   */
  place(originX: number, originY: number, scale: number, resWidth: number, resHeight: number): void {
    const u = this.vars.uniforms;
    u.uPlacement[0] = originX;
    u.uPlacement[1] = originY;
    u.uPlacement[2] = scale;
    u.uScreen[0] = resWidth;
    u.uScreen[1] = resHeight;
    this.vars.update();
  }

  /**
   * Stretch the current frame to a screen-space rectangle, ignoring its original bob draw offset. For GUI
   * chrome stretched into arbitrary window edges and bars: an OpenNorthland composition choice, since the
   * original's draw-site behavior has not been established. World sprites use {@link place}.
   */
  stretchToRect(
    x: number,
    y: number,
    width: number,
    height: number,
    resWidth: number,
    resHeight: number,
  ): void {
    // The quad no longer matches the frame's native geometry, so bust the setFrame memo: a later setFrame
    // with the same frame must rebuild the positions instead of keeping the stretched quad.
    this.lastAtlasW = -1;
    this.lastAtlasH = -1;
    const p = this.positions;
    p[0] = 0;
    p[1] = 0;
    p[2] = width;
    p[3] = 0;
    p[4] = width;
    p[5] = height;
    p[6] = 0;
    p[7] = height;
    const geo = this.geometry;
    geo.positions.set(this.positions);
    geo.getBuffer('aPosition').update();

    const u = this.vars.uniforms;
    u.uPlacement[0] = x;
    u.uPlacement[1] = y;
    u.uPlacement[2] = 1;
    u.uScreen[0] = resWidth;
    u.uScreen[1] = resHeight;
    this.vars.update();
  }

  /**
   * Pixi's `Mesh.destroy` only nulls `_geometry`/`_shader`, leaving the uploaded GPU buffers to the
   * renderer's GC sweep, and HUD panels churn PalettedSprites per rebuild - so release the per-sprite
   * geometry buffers and the Shader here. The GL program is `Shader.from`-cached and stays alive.
   */
  override destroy(options?: Parameters<Mesh['destroy']>[0]): void {
    const geometry = this.geometry;
    const shader = this.paletteShader;
    super.destroy(options);
    geometry.destroy(true);
    shader.destroy();
  }
}
