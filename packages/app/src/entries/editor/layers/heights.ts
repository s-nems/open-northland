import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { cellNode, nodeLift } from '@open-northland/render/data';
import { BitmapText, BufferImageSource, Container, Mesh, Texture } from 'pixi.js';
import { type CellGrid, type CellRange, groundGeometry } from './cells.js';

/** „Wysokości” (UI.md "View layers"): a wash from dark low ground to light high ground, the two ends of
 *  the legend's sign, eased so the common low and middle heights spread apart. Editor design values. */
const LOW_RGB = [0x3d, 0x5a, 0x2a] as const;
const HIGH_RGB = [0xdf, 0xe8, 0xc6] as const;
const WASH_ALPHA = 0.5;
const WASH_EASE = 0.5;
/** The highest height the editor writes (UI.md "Units"); a lane byte above it washes as brightly. */
const TOP_HEIGHT = 250;
/** One texel per lane byte value. */
const LANE_VALUES = 256;
const RGBA = 4;
const ALPHA = 3;
const OPAQUE = 0xff;
/** World px of a cell's height number, and its dark rim for contrast on any ground. Editor design values. */
const NUMBER_PX = 12;
const NUMBER_FILL = 0xfff6de;
const NUMBER_RIM = 0x0d100d;
const NUMBER_RIM_PX = 3;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
/** The middle of a number, and of a texel. */
const HALF = 0.5;

/** The wash per lane byte value. */
function washTexture(): Texture {
  const pixels = new Uint8Array(LANE_VALUES * RGBA);
  for (let value = 0; value < LANE_VALUES; value++) {
    const t = Math.min(1, value / TOP_HEIGHT) ** WASH_EASE;
    const at = value * RGBA;
    for (let channel = 0; channel < LOW_RGB.length; channel++) {
      pixels[at + channel] = Math.round((LOW_RGB[channel] ?? 0) * (1 - t) + (HIGH_RGB[channel] ?? 0) * t);
    }
    pixels[at + ALPHA] = Math.round(WASH_ALPHA * OPAQUE);
  }
  return new Texture({
    source: new BufferImageSource({ resource: pixels, width: LANE_VALUES, height: 1, scaleMode: 'linear' }),
  });
}

/**
 * „Wysokości”: the height wash over the ground mesh's triangles, blended between their corners as the
 * ground's own height is, and each cell's height as a number at its centre once there is room for it.
 * `heights` is the map's elevation lane, row-major per cell.
 */
export interface HeightsLayer {
  readonly wash: Container;
  readonly numbers: Container;
  drawWash(range: CellRange): void;
  /** Number the cells of `range`. */
  drawNumbers(range: CellRange): void;
  dispose(): void;
}

export function createHeightsLayer(cells: CellGrid, heights: readonly number[]): HeightsLayer {
  const texture = washTexture();
  const valueAt = (col: number, row: number): number => heights[row * cells.width + col] ?? 0;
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
  return {
    wash,
    numbers,
    drawWash(range) {
      const geometry = groundGeometry(range, cells, (_col, _row, _half, [hx, hy]) => {
        // The ground mesh's own rule: a border node lies flat, so it washes as height 0.
        const value = nodeLift(valueAt, hx, hy, cells.width, cells.height);
        return (value + HALF) / LANE_VALUES;
      });
      if (mesh === null) {
        mesh = new Mesh({ geometry, texture });
        wash.addChild(mesh);
        return;
      }
      const previous = mesh.geometry;
      mesh.geometry = geometry;
      previous.destroy();
    },
    drawNumbers(range) {
      const wanted = new Set<number>();
      for (let row = range.r0; row <= range.r1; row++) {
        for (let col = range.c0; col <= range.c1; col++) {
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
      wash.destroy({ children: true });
      numbers.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
