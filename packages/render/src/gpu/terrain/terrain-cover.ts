import type { BufferImageSource } from 'pixi.js';
import type { Viewport } from '../../data/projection/index.js';
import { type SectorSpan, sectorSpanOf, WEATHER_SECTOR_NODES } from '../../data/weather/field.js';
import {
  type GroundCoverUniforms,
  makeGroundCoverTexture,
  makeGroundCoverUniforms,
} from '../weather/ground-cover-shading.js';
import type { TerrainCoverBinding } from './shading.js';

/** Cover texels are RGBA bytes: wet, snow and dust, then rain falling, which shades nothing alone. */
const COVER_TEXEL_BYTES = 4;
const COVER_SHADING_CHANNELS = 3;

/**
 * The weather cover over the shaded ground: a grid of weather sectors bound into every shaded mesh, and
 * its switch, on only while one of its covered sectors can reach the culled view, since bare cover
 * draws the ground exactly as no cover does.
 */
export class TerrainCover {
  private uniforms: GroundCoverUniforms = makeGroundCoverUniforms();
  private texture: BufferImageSource = makeGroundCoverTexture(1, 1);
  /** True while a cover grid is set. */
  private set = false;
  /** Per sector, 1 where the cover shades the ground (wet, snow or dust above zero). */
  private shading = new Uint8Array(0);
  private sectorsX = 0;
  private sectorsY = 0;
  private readonly span: SectorSpan = { x0: 0, x1: 0, y0: 0, y1: 0 };

  /** `rebind` points the meshes bound to the cover at a resized texture before the old one goes. */
  constructor(private readonly rebind: (binding: TerrainCoverBinding) => void) {}

  /** What a shaded mesh binds. */
  binding(): TerrainCoverBinding {
    return { texture: this.texture, uniforms: this.uniforms };
  }

  /** A new map's cover: its own grid and switch, off. */
  start(): void {
    this.uniforms = makeGroundCoverUniforms();
    this.texture = makeGroundCoverTexture(1, 1);
  }

  /**
   * `texels` is a `sectorsX` by `sectorsY` RGBA grid of weather sectors (r wet, g snow, b dust, a rain
   * falling), the map's half-cell nodes split like the weather field; `null` switches the cover off.
   * `laneTexWidth` and `terrainHeight` place the grid over the brightness lane the shaded ground samples.
   */
  setGrid(
    texels: Uint8Array | null,
    sectorsX: number,
    sectorsY: number,
    laneTexWidth: number,
    terrainHeight: number,
    culled: Viewport | null,
  ): void {
    if (texels === null || laneTexWidth === 0 || texels.length !== sectorsX * sectorsY * COVER_TEXEL_BYTES) {
      this.set = false;
      this.switchFor(culled);
      return;
    }
    if (this.texture.width !== sectorsX || this.texture.height !== sectorsY) this.resize(sectorsX, sectorsY);
    const data = this.texture.resource as Uint8Array;
    data.set(texels);
    this.texture.update();
    // Brightness-lane UV to cover UV: the lane texel centres on its cell, the cell on node
    // (2c + 1/2 on average over the row stagger, 2r), and a cover texel on its sector's centre node.
    const spanX = sectorsX * WEATHER_SECTOR_NODES;
    const spanY = sectorsY * WEATHER_SECTOR_NODES;
    this.uniforms.uniforms.uCoverMap.set([
      (2 * laneTexWidth) / spanX,
      (2 * terrainHeight) / spanY,
      -0.5 / spanX,
      -1 / spanY,
    ]);
    this.uniforms.update();
    this.markShadingSectors(texels, sectorsX, sectorsY);
    this.set = true;
    this.switchFor(culled);
  }

  /** Turn the cover pass on only while a covered sector can reach `culled`. */
  switchFor(culled: Viewport | null): void {
    const uniforms = this.uniforms.uniforms;
    const on = this.set && this.reaches(culled) ? 1 : 0;
    if (uniforms.uCover === on) return;
    uniforms.uCover = on;
    this.uniforms.update();
  }

  /** The puddles' rain rings run on this clock; a dry frame after a dry frame, or a paused frame,
   *  writes nothing. */
  setClock(gameSeconds: number, rainFalling: number): void {
    const clock = this.uniforms.uniforms.uCoverClock;
    if (rainFalling === 0 && clock[1] === 0) return;
    if (clock[0] === Math.fround(gameSeconds) && clock[1] === Math.fround(rainFalling)) return;
    clock[0] = gameSeconds;
    clock[1] = rainFalling;
    this.uniforms.update();
  }

  destroy(): void {
    this.texture.destroy();
    this.set = false;
  }

  private markShadingSectors(texels: Uint8Array, sectorsX: number, sectorsY: number): void {
    const count = sectorsX * sectorsY;
    if (this.shading.length !== count) this.shading = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      let shading = 0;
      for (let c = 0; c < COVER_SHADING_CHANNELS; c++) shading |= texels[i * COVER_TEXEL_BYTES + c] ?? 0;
      this.shading[i] = shading > 0 ? 1 : 0;
    }
    this.sectorsX = sectorsX;
    this.sectorsY = sectorsY;
  }

  /** Whether a shading sector's bilinear reach touches the culled view; before any cull, any sector. */
  private reaches(vp: Viewport | null): boolean {
    if (vp === null) return this.shading.includes(1);
    const { x0, x1, y0, y1 } = sectorSpanOf(vp, this.sectorsX, this.sectorsY, this.span);
    for (let sy = y0; sy <= y1; sy++) {
      for (let sx = x0; sx <= x1; sx++) if (this.shading[sy * this.sectorsX + sx] === 1) return true;
    }
    return false;
  }

  private resize(sectorsX: number, sectorsY: number): void {
    const previous = this.texture;
    this.texture = makeGroundCoverTexture(sectorsX, sectorsY);
    this.rebind(this.binding());
    previous.destroy();
  }
}
