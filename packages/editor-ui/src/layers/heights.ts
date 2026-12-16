import {
  type CellBox,
  type ElevationField,
  halfCellToScreenX,
  halfCellToScreenY,
  type SceneTerrain,
} from '@open-northland/render';
import { cellNode, nodeLift, paintsWater } from '@open-northland/render/data';
import { BitmapText, BufferImageSource, Container, Mesh, Texture } from 'pixi.js';
import { type CellGrid, type CellRange, latticeGeometry } from './cells.js';
import { HEIGHT_WASH_ALPHA, heightRampColour } from './height-ramp.js';
import { countLandHeights, type HeightRange, type LandHeights } from './land-heights.js';
import { LABEL_FONT } from './map-label.js';
import { rgbChannels } from './rgb.js';
import type { DrawnTile } from './tiles.js';

/** Texels of the wash's ramp from the land's low end to its high end. */
const RAMP_TEXELS = 256;
/** The texture's two rows, sampled at their middles: the ramp at the wash's alpha, and the same colours
 *  clear, which water takes, so a shore fades from the one to the other. */
const RAMP_ROWS = 2;
const LAND_V = 0.25;
const WATER_V = 0.75;
const RGBA = 4;
const ALPHA = 3;
const OPAQUE = 0xff;
/** A cell's two ground triangles, each half of its water. */
const HALVES = 2;
/** World px of a cell's height number, and its dark rim for contrast on any ground. Editor design values. */
const NUMBER_PX = 12;
const NUMBER_FILL = 0xfff6de;
const NUMBER_RIM = 0x0d100d;
const NUMBER_RIM_PX = 3;
/** The middle of a number, of a texel and of the ramp. */
const HALF = 0.5;
/** The most the ramp bends to put the land's middle height at its middle. An editor design value. */
const BEND_LIMIT = 3;

/** How the wash lays heights along its ramp: from `low` over `span`, bent by `exponent`. */
export interface RampFit {
  readonly low: number;
  readonly span: number;
  readonly exponent: number;
}

/** The fit of `range`: the land's middle height takes the ramp's middle colour, so land crowded at one
 *  end of the range still runs most of the ramp, bent no more than `BEND_LIMIT` either way. */
export function rampFit(range: HeightRange): RampFit {
  const span = range.high - range.low;
  const middle = span > 0 ? (range.middle - range.low) / span : HALF;
  // Land all at one end bends the ramp as far as it goes towards that end.
  const bend = middle <= 0 ? 1 / BEND_LIMIT : middle >= 1 ? BEND_LIMIT : Math.log(HALF) / Math.log(middle);
  return { low: range.low, span, exponent: Math.min(BEND_LIMIT, Math.max(1 / BEND_LIMIT, bend)) };
}

/** Where a lattice vertex of `height`, its cell `water` part water, samples the wash: along the ramp as
 *  `fit` lays it, at an end past the range, in its middle on land of one height; on the land's row, the
 *  clear row or between them. */
export function writeHeightUv(
  height: number,
  water: number,
  fit: RampFit,
  uvs: Float32Array,
  at: number,
): void {
  const t = fit.span > 0 ? Math.min(1, Math.max(0, (height - fit.low) / fit.span)) ** fit.exponent : HALF;
  uvs[at] = (t * (RAMP_TEXELS - 1) + HALF) / RAMP_TEXELS;
  uvs[at + 1] = LAND_V + water * (WATER_V - LAND_V);
}

/** The ramp over land in its first row, and clear over water in its second. */
function rampTexture(): Texture {
  const pixels = new Uint8Array(RAMP_TEXELS * RAMP_ROWS * RGBA);
  for (let texel = 0; texel < RAMP_TEXELS; texel++) {
    const colour = heightRampColour(texel / (RAMP_TEXELS - 1));
    for (let row = 0; row < RAMP_ROWS; row++) {
      const at = (row * RAMP_TEXELS + texel) * RGBA;
      pixels.set(rgbChannels(colour), at);
      pixels[at + ALPHA] = row === 0 ? Math.round(HEIGHT_WASH_ALPHA * OPAQUE) : 0;
    }
  }
  return new Texture({
    source: new BufferImageSource({
      resource: pixels,
      width: RAMP_TEXELS,
      height: RAMP_ROWS,
      scaleMode: 'linear',
    }),
  });
}

/**
 * „Wysokości”: the height wash on the ground's lattice (`latticeGeometry`), its colour blending between
 * the cells' heights along the height ramp from the land's low end to its high end, clear over water.
 * Each cell's height shows as a number at its centre once there is room for it. `terrain`'s elevation
 * and ground lanes are read as they stand.
 */
export interface HeightsLayer {
  readonly numbers: Container;
  /** The ramp's ends, the land counted the first time they are read. */
  readonly range: HeightRange;
  /** The wash over the cells of `range`. */
  washTile(range: CellRange): DrawnTile;
  /** Number the cells of `range`. */
  drawNumbers(range: CellRange): void;
  /** The numbers of the cells of `box`, of every cell when null, are written anew at the next draw. */
  forgetNumbers(box: CellRange | null): void;
  /** The cells of `box` changed height or ground: whether the ramp's ends moved. */
  settled(box: CellBox): boolean;
  dispose(): void;
}

export function createHeightsLayer(
  cells: CellGrid,
  elevation: ElevationField,
  terrain: SceneTerrain,
): HeightsLayer {
  const texture = rampTexture();
  const heights = terrain.elevation ?? [];
  /** Whether each ground pattern paints water, for the dictionary as it stands. */
  let patternWater: {
    readonly of: readonly string[];
    readonly count: number;
    readonly water: boolean[];
  } | null = null;
  const waterPatterns = (): readonly boolean[] => {
    const patterns = terrain.ground?.patterns ?? [];
    if (patternWater?.of !== patterns || patternWater.count !== patterns.length)
      patternWater = { of: patterns, count: patterns.length, water: patterns.map(paintsWater) };
    return patternWater.water;
  };
  /** A cell's share of water, by its two triangles: 0, a half or 1. */
  const waterOf = (water: readonly boolean[], cell: number): number => {
    const { ground } = terrain;
    if (ground === undefined) return 0;
    return ((water[ground.a[cell] ?? -1] ? 1 : 0) + (water[ground.b[cell] ?? -1] ? 1 : 0)) / HALVES;
  };
  let land: LandHeights | null = null;
  const landHeights = (): LandHeights => {
    land ??= countLandHeights(
      heights,
      cells.width,
      cells.height,
      (cell) => waterOf(waterPatterns(), cell) === 1,
    );
    return land;
  };
  const cellOf = (col: number, row: number): number =>
    Math.min(cells.height - 1, Math.max(0, row)) * cells.width + Math.min(cells.width - 1, Math.max(0, col));
  const numbers = new Container();
  /** The number on each cell shown, by row-major cell index, and numbers off screen to reuse. */
  const shown = new Map<number, BitmapText>();
  const spare: BitmapText[] = [];
  const makeNumber = (): BitmapText => {
    const made = new BitmapText({
      text: '',
      style: {
        fontFamily: LABEL_FONT,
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
  const release = (cell: number, number: BitmapText): void => {
    number.visible = false;
    spare.push(number);
    shown.delete(cell);
  };
  return {
    numbers,
    get range() {
      return landHeights().range;
    },
    washTile(band) {
      const fit = rampFit(landHeights().range);
      const water = waterPatterns();
      const geometry = latticeGeometry(band, cells, elevation, (col, row, uvs, at) => {
        const cell = cellOf(col, row);
        writeHeightUv(heights[cell] ?? fit.low, waterOf(water, cell), fit, uvs, at);
      });
      const mesh = new Mesh({ geometry, texture });
      return {
        view: mesh,
        dispose() {
          mesh.destroy();
          geometry.destroy();
        },
      };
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
          number.text = String(heights[cellOf(col, row)] ?? 0);
          const [hx, hy] = cellNode(col, row);
          number.position.set(
            halfCellToScreenX(hx, hy),
            halfCellToScreenY(hy) - nodeLift(cells.liftAt, hx, hy, cells.width, cells.height),
          );
          number.visible = true;
          shown.set(cell, number);
        }
      }
      for (const [cell, number] of shown) if (!wanted.has(cell)) release(cell, number);
    },
    forgetNumbers(box) {
      for (const [cell, number] of shown) {
        const col = cell % cells.width;
        const row = Math.floor(cell / cells.width);
        if (box === null || (col >= box.c0 && col <= box.c1 && row >= box.r0 && row <= box.r1))
          release(cell, number);
      }
    },
    settled: (box) => land?.recount(box) ?? false,
    dispose() {
      numbers.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
