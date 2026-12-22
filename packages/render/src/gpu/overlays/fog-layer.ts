import { FOG_STATE, type FogView } from '@open-northland/sim';
import { BufferImageSource, Container, Mesh, MeshGeometry, Texture, type TextureSource } from 'pixi.js';
import {
  ALPHA_BYTE,
  FOG_EXPLORED_ALPHA,
  FOG_UNEXPLORED_ALPHA,
  fogWashIndices,
  fogWashPositions,
  fogWashVertexAlphas,
  TEXEL_BYTES,
} from '../../data/fog/index.js';
import { TILE_HALF_H, TILE_HALF_W, type Viewport, visibleTileRange } from '../../data/projection/index.js';
import type { ElevationField } from '../../data/terrain/index.js';
import { destroyMeshChildren } from '../mesh-teardown.js';

/**
 * The fog-of-war wash over the ground. The sim's VisionSystem decides which cell is unexplored,
 * explored-but-unwatched, or visible and hands the mask over as a {@link FogView}; this layer is a pure
 * projection of it. Only the visible cell band is rasterized, and only when the band moved, the mask
 * rebuilt (`FogView.generation`), the viewer changed seat (`FogView.player`), the fog mode changed
 * (`FogView.mode` remaps what `stateAt` reports), or the terrain under it changed.
 *
 * Drawn over the ground mesh's own lifted triangles with one alpha per cell-centre vertex, interpolated
 * across each triangle. Original behavior: unexplored map points draw at zero brightness and the ground
 * triangles shade between their corners, so the fog's edge runs along the triangle lattice in hexagons.
 * The explored-grey alpha has no original counterpart and blends the same way; both alphas are tuned by
 * eye. The per-cell alpha texture stays for the shaders that sample the fog ({@link FogWashMask}); the
 * mesh reads its alpha off {@link alphaRamp} instead, so Pixi's stock mesh shader interpolates it. Only
 * triangles with a fogged corner draw, so watched ground costs no fill.
 */

/** Cells beyond the visible band the wash also covers, so its edge never shows during a pan. */
const FOG_BAND_MARGIN = 3;

/** Texture allocation step (texels) - grow-only, so a steady pan never re-allocates GPU memory. */
const TEXTURE_QUANT = 64;

/** Entries of the alpha ramp, one per alpha byte value. */
const RAMP_TEXELS = 256;

/**
 * A black texture whose texel `a` has alpha `a`. Linear filtering of a linear ramp is linear, so a vertex
 * UV at texel centre `(a + 0.5) / RAMP_TEXELS` interpolates the alpha exactly as a per-vertex colour would.
 */
function alphaRamp(): Texture {
  const ramp = new Uint8Array(RAMP_TEXELS * TEXEL_BYTES);
  for (let a = 0; a < RAMP_TEXELS; a++) ramp[a * TEXEL_BYTES + ALPHA_BYTE] = a;
  return new Texture({
    source: new BufferImageSource({ resource: ramp, width: RAMP_TEXELS, height: 1, scaleMode: 'linear' }),
  });
}

function rampUvs(alphas: Uint8Array): Float32Array {
  const uvs = new Float32Array(alphas.length * 2);
  for (let v = 0; v < alphas.length; v++) {
    uvs[v * 2] = ((alphas[v] ?? 0) + 0.5) / RAMP_TEXELS;
    uvs[v * 2 + 1] = 0.5;
  }
  return uvs;
}

/** Where the wash's texture lies in the world, for a shader that samples it: one texel per cell. */
export interface FogWashMask {
  /** Null while the fog is off. */
  readonly source: TextureSource | null;
  /** World px of the band's first texel corner. */
  readonly originX: number;
  readonly originY: number;
  /** Texels of the band in use, and of the whole texture. */
  readonly bandW: number;
  readonly bandH: number;
  readonly texW: number;
  readonly texH: number;
}

type MutableFogWashMask = { -readonly [K in keyof FogWashMask]: FogWashMask[K] };

export class FogLayer {
  readonly container = new Container();
  private readonly mesh = new Mesh({ geometry: new MeshGeometry({}) });
  private texture: Texture | null = null;
  private readonly ramp = alphaRamp();
  private buffer: Uint8Array = new Uint8Array(0);
  /** Allocated texture dims in texels; grow-only. */
  private texW = 0;
  private texH = 0;
  /** Signature of the frame last rasterized - an unchanged signature skips the rebuild. */
  private key = '';
  /** Signature of the vertex lattice, which moves with the band and the terrain but not the mask. */
  private geometryKey = '';
  /** The terrain the wash was last lifted over, and a count of the fields seen, for the signature. */
  private elevation: ElevationField | undefined;
  private elevationVersion = 0;
  private readonly washMask: MutableFogWashMask = {
    source: null,
    originX: 0,
    originY: 0,
    bandW: 0,
    bandH: 0,
    texW: 0,
    texH: 0,
  };

  constructor() {
    this.mesh.visible = false;
    this.mesh.texture = this.ramp;
    this.container.addChild(this.mesh);
  }

  /** The wash as drawn, rewritten in place on every rebuild. */
  get mask(): FogWashMask {
    return this.washMask;
  }

  /** Re-rasterize the visible band of `view`'s mask over `elevation`'s terrain; `null` clears the wash
   *  (fog off). `vp` must already reach `elevation.maxLift` past the screen's bottom edge, where lifted
   *  ground from further south rises into view. */
  update(view: FogView | null, vp: Viewport, elevation?: ElevationField): void {
    if (view === null) {
      if (this.key !== '') {
        this.mesh.visible = false;
        this.washMask.source = null;
        this.key = '';
      }
      return;
    }
    if (elevation !== this.elevation) {
      this.elevation = elevation;
      this.elevationVersion++;
    }
    const band = visibleTileRange(vp, view.cellsWide, view.cellsHigh, FOG_BAND_MARGIN);
    const bandKey = `${band.minCol},${band.maxCol},${band.minRow},${band.maxRow}`;
    const key = `${bandKey}:${view.player}:${view.generation}:${view.mode}:${this.elevationVersion}`;
    if (key === this.key) return;

    const bandW = band.maxCol - band.minCol + 1;
    const bandH = band.maxRow - band.minRow + 1;
    this.ensureTexture(bandW, bandH);
    const texture = this.texture;
    if (texture === null) return; // ensureTexture always sets it

    // The texture may be quantized larger than the band; only the band's texels are written and read.
    const buf = this.buffer;
    for (let j = 0; j < bandH; j++) {
      const rowBase = j * this.texW;
      for (let i = 0; i < bandW; i++) {
        const state = view.stateAt(band.minCol + i, band.minRow + j);
        buf[(rowBase + i) * TEXEL_BYTES + ALPHA_BYTE] =
          state === FOG_STATE.VISIBLE
            ? 0
            : state === FOG_STATE.EXPLORED
              ? FOG_EXPLORED_ALPHA
              : FOG_UNEXPLORED_ALPHA;
      }
    }
    texture.source.update();
    const geometryKey = `${bandKey}:${this.elevationVersion}`;
    const alphas = fogWashVertexAlphas(band, buf, this.texW);
    const uvs = rampUvs(alphas);
    const indices = fogWashIndices(band, alphas);
    if (geometryKey !== this.geometryKey) {
      const previous = this.mesh.geometry;
      this.mesh.geometry = new MeshGeometry({
        positions: fogWashPositions(band, view.cellsWide, view.cellsHigh, elevation),
        uvs,
        indices,
      });
      previous.destroy(true);
      this.geometryKey = geometryKey;
    } else {
      this.mesh.geometry.uvs = uvs;
      this.mesh.geometry.indices = indices;
    }
    // The flat box a sampling shader maps the band to: texel (i, j) centres on cell (minCol+i, minRow+j)
    // at (2c·HALF_W, r·HALF_H), so the box starts half a texel before the first centre.
    const mask = this.washMask;
    mask.source = texture.source;
    mask.originX = 2 * TILE_HALF_W * band.minCol - TILE_HALF_W;
    mask.originY = TILE_HALF_H * band.minRow - TILE_HALF_H / 2;
    mask.bandW = bandW;
    mask.bandH = bandH;
    mask.texW = this.texW;
    mask.texH = this.texH;
    // Nothing hidden, nothing to draw: Pixi draws a small mesh left without triangles with the triangles
    // its batch held before.
    this.mesh.visible = indices.length > 0;
    // Marked only now: a failed alloc above retries next frame instead of skipping on a stale signature.
    this.key = key;
  }

  /** Grow-only quantized allocation of the CPU buffer + linear-filtered GPU texture. Growth resizes the
   *  one source in place: a shader still binding it keeps a live resource instead of a destroyed one. */
  private ensureTexture(w: number, h: number): void {
    const quantW = Math.ceil(w / TEXTURE_QUANT) * TEXTURE_QUANT;
    const quantH = Math.ceil(h / TEXTURE_QUANT) * TEXTURE_QUANT;
    if (this.texture !== null && this.texW >= quantW && this.texH >= quantH) return;
    this.texW = Math.max(quantW, this.texW);
    this.texH = Math.max(quantH, this.texH);
    this.buffer = new Uint8Array(this.texW * this.texH * 4); // RGB stay 0 (black); alpha is written per band
    if (this.texture !== null) {
      this.texture.source.resource = this.buffer;
      this.texture.source.resize(this.texW, this.texH);
      return;
    }
    this.texture = new Texture({
      source: new BufferImageSource({
        resource: this.buffer,
        width: this.texW,
        height: this.texH,
        scaleMode: 'linear',
      }),
    });
  }

  destroy(): void {
    this.washMask.source = null;
    // Unloaded, not destroyed: Pixi's shared mesh shader keeps the last drawn texture (the ramp), and a
    // fog-sampling shader the mask, bound until its renderer goes, and destroying a bound source is a
    // Pixi warning. Unloading frees the GPU copy.
    this.texture?.source.unload();
    this.texture?.destroy(false);
    this.ramp.source.unload();
    this.ramp.destroy(false);
    destroyMeshChildren(this.container);
    this.container.destroy({ children: true });
  }
}
