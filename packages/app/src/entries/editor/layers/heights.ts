import { type ElevationField, halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import {
  cellNode,
  fogWashIndices,
  fogWashLattice,
  fogWashPositions,
  nodeLift,
} from '@open-northland/render/data';
import { BitmapText, BufferImageSource, Container, Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { CellGrid, CellRange } from './cells.js';

/** „Wysokości” (UI.md "View layers"): a wash from dark low ground to light high ground, the two ends of
 *  the legend's sign. Editor design values. */
const LOW_RGB = [0x3d, 0x5a, 0x2a] as const;
const HIGH_RGB = [0xdf, 0xe8, 0xc6] as const;
const WASH_ALPHA = 0.5;
/** Texels of the wash's ramp from the map's lowest height to its highest. */
const RAMP_TEXELS = 256;
const RGBA = 4;
const ALPHA = 3;
const OPAQUE = 0xff;
const XY = 2;
/** World px of a cell's height number, and its dark rim for contrast on any ground. Editor design values. */
const NUMBER_PX = 12;
const NUMBER_FILL = 0xfff6de;
const NUMBER_RIM = 0x0d100d;
const NUMBER_RIM_PX = 3;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
/** The middle of a number, and of a texel. */
const HALF = 0.5;
/** Strip textures sample their one row at its middle. */
const STRIP_V = 0.5;
/** Every lattice vertex washes, so the fog wash's rule of skipping clear triangles keeps all of them. */
const SHOWN = 1;

/** The lowest and the highest height of a map, the ends of the wash. */
export interface HeightRange {
  readonly low: number;
  readonly high: number;
}

/** The map's own range of heights, so a map that spans a few units still shows its relief. */
export function heightRange(heights: readonly number[]): HeightRange {
  if (heights.length === 0) return { low: 0, high: 0 };
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const height of heights) {
    low = Math.min(low, height);
    high = Math.max(high, height);
  }
  return { low, high };
}

/** The wash from the low colour to the high one. */
function rampTexture(): Texture {
  const pixels = new Uint8Array(RAMP_TEXELS * RGBA);
  for (let texel = 0; texel < RAMP_TEXELS; texel++) {
    const t = texel / (RAMP_TEXELS - 1);
    const at = texel * RGBA;
    for (let channel = 0; channel < LOW_RGB.length; channel++) {
      pixels[at + channel] = Math.round((LOW_RGB[channel] ?? 0) * (1 - t) + (HIGH_RGB[channel] ?? 0) * t);
    }
    pixels[at + ALPHA] = Math.round(WASH_ALPHA * OPAQUE);
  }
  return new Texture({
    source: new BufferImageSource({ resource: pixels, width: RAMP_TEXELS, height: 1, scaleMode: 'linear' }),
  });
}

/**
 * „Wysokości”: the height wash on the fog wash's lattice, which lifts its vertices as the ground mesh
 * does and keeps a steep slope from folding a strip over the one behind it, so the wash never stacks;
 * the shade blends between the cells' heights from the map's lowest to its highest. Each cell's height
 * shows as a number at its centre once there is room for it. `heights` is the map's elevation lane,
 * row-major per cell.
 */
export interface HeightsLayer {
  readonly wash: Container;
  readonly numbers: Container;
  drawWash(range: CellRange): void;
  /** Number the cells of `range`. */
  drawNumbers(range: CellRange): void;
  dispose(): void;
}

export function createHeightsLayer(
  cells: CellGrid,
  elevation: ElevationField,
  heights: readonly number[],
  range: HeightRange,
): HeightsLayer {
  const texture = rampTexture();
  const span = range.high - range.low;
  const valueAt = (col: number, row: number): number => {
    const clampedCol = Math.min(cells.width - 1, Math.max(0, col));
    const clampedRow = Math.min(cells.height - 1, Math.max(0, row));
    return heights[clampedRow * cells.width + clampedCol] ?? range.low;
  };
  const rampAt = (height: number): number => {
    const t = span > 0 ? (height - range.low) / span : 0;
    return (t * (RAMP_TEXELS - 1) + HALF) / RAMP_TEXELS;
  };
  const wash = new Container();
  let mesh: Mesh | null = null;
  const numbers = new Container();
  /** The number on each cell shown, by row-major cell index, and numbers off screen to reuse. */
  const shown = new Map<number, BitmapText>();
  const spare: BitmapText[] = [];
  const makeNumber = (): BitmapText => {
    const made = new BitmapText({
      text: '',
      style: {
        fontFamily: NUMBER_FONT,
        fontSize: NUMBER_PX,
        fontWeight: 'bold',
        fill: NUMBER_FILL,
        stroke: { color: NUMBER_RIM, width: NUMBER_RIM_PX },
      },
    });
    made.anchor.set(HALF);
    numbers.addChild(made);
    return made;
  };
  const washGeometry = (band: CellRange): MeshGeometry => {
    const tiles = { minCol: band.c0, maxCol: band.c1, minRow: band.r0, maxRow: band.r1 };
    const { cols, rows } = fogWashLattice(tiles);
    const uvs = new Float32Array(cols * rows * XY);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const at = (j * cols + i) * XY;
        uvs[at] = rampAt(valueAt(tiles.minCol - 1 + i, tiles.minRow + j));
        uvs[at + 1] = STRIP_V;
      }
    }
    return new MeshGeometry({
      positions: fogWashPositions(tiles, cells.width, cells.height, elevation),
      uvs,
      indices: fogWashIndices(tiles, new Uint8Array(cols * rows).fill(SHOWN)),
    });
  };
  return {
    wash,
    numbers,
    drawWash(band) {
      const geometry = washGeometry(band);
      if (mesh === null) {
        mesh = new Mesh({ geometry, texture });
        wash.addChild(mesh);
        return;
      }
      const previous = mesh.geometry;
      mesh.geometry = geometry;
      previous.destroy();
    },
    drawNumbers(band) {
      const wanted = new Set<number>();
      for (let row = band.r0; row <= band.r1; row++) {
        for (let col = band.c0; col <= band.c1; col++) {
          const cell = row * cells.width + col;
          wanted.add(cell);
          // A number already shown keeps its text: setting it lays its glyphs out again.
          if (shown.has(cell)) continue;
          const number = spare.pop() ?? makeNumber();
          number.text = String(valueAt(col, row));
          const [hx, hy] = cellNode(col, row);
          number.position.set(
            halfCellToScreenX(hx, hy),
            halfCellToScreenY(hy) - nodeLift(cells.liftAt, hx, hy, cells.width, cells.height),
          );
          number.visible = true;
          shown.set(cell, number);
        }
      }
      for (const [cell, number] of shown) {
        if (wanted.has(cell)) continue;
        number.visible = false;
        spare.push(number);
        shown.delete(cell);
      }
    },
    dispose() {
      mesh?.geometry.destroy();
      wash.destroy({ children: true });
      numbers.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
