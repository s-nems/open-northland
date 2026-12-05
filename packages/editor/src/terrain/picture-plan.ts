import { type CellSize, type SideRefusal, sideRefusal } from '../model/index.js';
import type { GroundPlan } from './blank-map.js';
import type { GroundRules } from './ground-rules.js';

/** One row of the legend of a map picture: the palette index and the colour that stand for a
 *  material. */
export interface PictureColour {
  /** The entry of a picture's palette that stands for the material. */
  readonly index: number;
  /** `0xRRGGBB`: the colour that stands for the material in any picture. */
  readonly colour: number;
  /** The material, one of the content's (`GroundRules.materials`). */
  readonly material: string;
}

/**
 * Every ground a map picture can stand for, in the legend's order. Original behavior: the original
 * editor's data file `edit/mapgeneration/patternprioritys.cif` gives each ground of a plan picture a
 * palette index (key `PaletteIndex`): 0 deep water, 1 shallow water, 2 beach, 3 mud, 4 meadow, 5 and 6
 * the darker meadows under forest, 7 swamp, 8 stony desert, 10 rock, 13 snow, 14 void, 15 paving, 16
 * to 19 the brown deserts A to D, 20 the quiet beach, 21 ice and 22 lava; the legend picture shipped
 * with it names 13 and 21 the other way round, and the data decides. That it read a PCX plan by
 * palette index alone fits the example plans shipped with it but is unconfirmed against the running
 * original, as is its leaving a pixel of another index on the ground the map started with. The colours,
 * indexes 24 and up and the ground of an unknown pixel are editor design values. A ground the
 * content gains joins here with an index of its own, so a picture drawn before keeps its meaning.
 */
export const PICTURE_LEGEND: readonly PictureColour[] = [
  { index: 4, colour: 0x5bb544, material: 'meadow green' },
  { index: 6, colour: 0x348c3c, material: 'meadow dark' },
  { index: 5, colour: 0x1e5e2a, material: 'meadow MegaDark' },
  { index: 32, colour: 0x8a9a4e, material: 'moss 2x2' },
  { index: 33, colour: 0x9a7468, material: 'heath 2x2' },
  { index: 34, colour: 0x7c7a50, material: 'tundra 2x2' },
  { index: 35, colour: 0xa8502f, material: 'redEarth 2x2' },
  { index: 36, colour: 0xcfc2ad, material: 'crackedClay 2x2' },
  { index: 37, colour: 0xbcb8b0, material: 'pebbles 2x2' },
  { index: 38, colour: 0x50566a, material: 'ash 2x2' },
  { index: 24, colour: 0xa87b4f, material: 'desertBrown 3x3' },
  { index: 16, colour: 0xd4b07a, material: 'desertBrown a' },
  { index: 17, colour: 0xc49a5c, material: 'desertBrown b' },
  { index: 18, colour: 0xb08343, material: 'desertBrown c' },
  { index: 19, colour: 0x936a2e, material: 'desertBrown d' },
  { index: 3, colour: 0x6e4520, material: 'mud 2x2' },
  { index: 21, colour: 0xb8e2ee, material: 'ice 2x2' },
  { index: 25, colour: 0xdde3ea, material: 'snow buildable 2x2' },
  { index: 2, colour: 0xe9d68b, material: 'sand 2x2' },
  { index: 20, colour: 0xcdb96a, material: 'sandNosound 2x2' },
  { index: 29, colour: 0xe0b54a, material: 'sand' },
  { index: 8, colour: 0xa39a7c, material: 'desertStone 3x3' },
  { index: 26, colour: 0x8c8466, material: 'desertStone oracle' },
  { index: 27, colour: 0x6f6856, material: 'desertStone underworld' },
  { index: 15, colour: 0x9c8f86, material: 'plaster 1x1' },
  { index: 10, colour: 0x6b6b6b, material: 'mountain 3x3' },
  { index: 28, colour: 0x3f3d3a, material: 'mountain all' },
  { index: 13, colour: 0xf5f7fa, material: 'snow 2x2' },
  { index: 39, colour: 0xa9b4c2, material: 'dirtySnow 2x2' },
  { index: 7, colour: 0x5d6b3a, material: 'swamp 1x1' },
  { index: 22, colour: 0xc8401c, material: 'lava 1x1' },
  { index: 14, colour: 0x202020, material: 'misc' },
  { index: 30, colour: 0x7fd0e8, material: 'water bright' },
  { index: 1, colour: 0x3e9bd6, material: 'water shallow' },
  { index: 0, colour: 0x1b4f8f, material: 'water 2x2' },
  { index: 31, colour: 0x123660, material: 'water all' },
];

/** The rows of {@link PICTURE_LEGEND} whose material a tool of `rules`' content paints. */
export function pictureLegend(rules: Pick<GroundRules, 'materials'>): readonly PictureColour[] {
  const painted = new Set(rules.materials.filter(({ tool }) => tool !== null).map(({ name }) => name));
  return PICTURE_LEGEND.filter(({ material }) => painted.has(material));
}

/** The pixels of a map picture: a palette picture's indexes with its palette where it has one, or
 *  straight RGBA. */
export type PicturePixels =
  | {
      readonly kind: 'indexed';
      readonly width: number;
      readonly height: number;
      readonly pixels: Uint8Array;
      /** 256 RGB triples. */
      readonly palette: Uint8Array | undefined;
    }
  | {
      readonly kind: 'rgba';
      readonly width: number;
      readonly height: number;
      readonly rgba: Uint8Array | Uint8ClampedArray;
    };

/** In a plan's cells: a pixel of a colour no legend row stands for. */
export const UNRECOGNISED = 0xff;

/** A colour of the picture no legend row stands for, and on how many cells. */
interface StrangeColour {
  /** `0xRRGGBB`, null for an index of a picture without a palette. */
  readonly colour: number | null;
  readonly cells: number;
}

/** What a map picture lays: one cell a pixel, its size the picture's. */
export interface PicturePlan {
  readonly size: CellSize;
  /** The materials the picture holds, in the legend's order. */
  readonly names: readonly string[];
  /** Cell by cell row by row, the index into `names`, or {@link UNRECOGNISED}. */
  readonly cells: Uint8Array;
  /** How many cells hold each of `names`. */
  readonly counts: readonly number[];
  /** How many cells hold a colour no legend row stands for and no neighbour's ground took. */
  readonly unrecognised: number;
  /** The most common of those colours, most cells first, at most {@link SHOWN_STRANGE_COLOURS}. */
  readonly strangeColours: readonly StrangeColour[];
}

/** Why a picture lays no map: a side the editor refuses, or no pixel of a legend colour. */
export type PictureRefusal =
  | { readonly refused: 'side'; readonly why: SideRefusal; readonly size: CellSize }
  | { readonly refused: 'noLegendColour' };

/** The strange colours a plan names, and the most distinct ones it counts apart before it lumps the
 *  rest together: a photograph holds a colour a pixel. Editor design values. */
const SHOWN_STRANGE_COLOURS = 4;
const COUNTED_STRANGE_COLOURS = 4096;

const OPAQUE = 0xff;
const CHANNELS = 4;
const RGB = 3;
const PALETTE_ENTRIES = 0x100;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
/** A cell's middle, half a cell from its corner. */
const HALF_CELL = 0.5;

/** The size of `pixels` as a map's, or why the editor refuses it. */
function sideOf({ width, height }: PicturePixels): PictureRefusal | null {
  for (const side of [width, height]) {
    const why = sideRefusal(side);
    if (why !== null) return { refused: 'side', why, size: { width, height } };
  }
  return null;
}

const rgbAt = (bytes: ArrayLike<number>, at: number): number =>
  ((bytes[at] ?? 0) << RED_SHIFT) | ((bytes[at + 1] ?? 0) << GREEN_SHIFT) | (bytes[at + 2] ?? 0);

/** Counts the cells of each strange colour, apart up to {@link COUNTED_STRANGE_COLOURS} of them. */
function strangeCounter() {
  const counts = new Map<number | null, number>();
  return {
    add(colour: number | null): void {
      const held = counts.get(colour);
      if (held !== undefined) counts.set(colour, held + 1);
      else if (counts.size < COUNTED_STRANGE_COLOURS) counts.set(colour, 1);
    },
    commonest(): readonly StrangeColour[] {
      return [...counts]
        .map(([colour, cells]) => ({ colour, cells }))
        .sort((one, other) => other.cells - one.cells)
        .slice(0, SHOWN_STRANGE_COLOURS);
    },
  };
}

/** The eight cells round a cell of a picture, as column and row steps. */
const AROUND: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/**
 * Gives each cell of `slots` of no legend colour that `joins` lets join the slot most of its eight
 * neighbours hold, the lower slot on a tie, so a pixel a paint program blended between two grounds
 * joins one of them. Neighbours are read as they were before, so no ground spreads further than a
 * pixel; a cell with no neighbour of a legend colour stays {@link UNRECOGNISED}.
 */
function joinNeighbours(
  slots: Uint8Array,
  width: number,
  height: number,
  joins: (cell: number) => boolean,
): void {
  const before = slots.slice();
  const found = new Uint8Array(AROUND.length);
  for (let cell = 0; cell < before.length; cell++) {
    if (before[cell] !== UNRECOGNISED || !joins(cell)) continue;
    const column = cell % width;
    const row = (cell - column) / width;
    let held = 0;
    for (const [dx, dy] of AROUND) {
      const x = column + dx;
      const y = row + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const slot = before[y * width + x] ?? UNRECOGNISED;
      if (slot !== UNRECOGNISED) found[held++] = slot;
    }
    let best = UNRECOGNISED;
    let most = 0;
    for (let at = 0; at < held; at++) {
      const slot = found[at] ?? UNRECOGNISED;
      let count = 0;
      for (let other = 0; other < held; other++) if (found[other] === slot) count++;
      if (count > most || (count === most && slot < best)) {
        best = slot;
        most = count;
      }
    }
    slots[cell] = best;
  }
}

/**
 * The plan `pixels` lay by `legend`, one cell a pixel. A pixel stands for the material whose legend
 * colour it has. A palette picture none of whose pixels has a legend colour, such as one drawn for the
 * original editor or without a palette, is read by palette index instead. An opaque pixel neither names
 * takes the ground most of its neighbours have ({@link joinNeighbours}); one no neighbour of a legend
 * colour touches, or an RGBA pixel that is not opaque, is {@link UNRECOGNISED}. Refuses a side the
 * editor refuses before reading a pixel, and a picture with no pixel of the legend. Throws a RangeError
 * for a legend of {@link UNRECOGNISED} rows or more. It costs a few passes over the pixels.
 */
export function planPicture(
  pixels: PicturePixels,
  legend: readonly PictureColour[],
): PicturePlan | PictureRefusal {
  if (legend.length >= UNRECOGNISED) throw new RangeError(`picture plan: a legend of ${legend.length} rows`);
  const refused = sideOf(pixels);
  if (refused !== null) return refused;
  const { width, height } = pixels;
  const byColour = new Map(legend.map((row, slot) => [row.colour, slot]));
  const byIndex = new Map(legend.map((row, slot) => [row.index, slot]));
  /** Each cell's legend slot, {@link UNRECOGNISED} for none; the legend holds fewer rows. */
  const slots = new Uint8Array(width * height);
  /** The colour a cell shows, which the plan names for a cell of no legend colour. */
  let colourAt: (cell: number) => number | null;
  let opaque: (cell: number) => boolean;
  if (pixels.kind === 'indexed') {
    const { palette } = pixels;
    const used = new Uint32Array(PALETTE_ENTRIES);
    for (let cell = 0; cell < slots.length; cell++) {
      const index = pixels.pixels[cell] ?? 0;
      used[index] = (used[index] ?? 0) + 1;
    }
    const colourOf = (index: number): number | null =>
      palette === undefined ? null : rgbAt(palette, index * RGB);
    const byColours = used.some((cells, index) => cells > 0 && byColour.has(colourOf(index) ?? -1));
    const slotOfIndex = new Uint8Array(PALETTE_ENTRIES);
    for (let index = 0; index < PALETTE_ENTRIES; index++) {
      const slot = byColours ? byColour.get(colourOf(index) ?? -1) : byIndex.get(index);
      slotOfIndex[index] = slot ?? UNRECOGNISED;
    }
    for (let cell = 0; cell < slots.length; cell++) {
      slots[cell] = slotOfIndex[pixels.pixels[cell] ?? 0] ?? UNRECOGNISED;
    }
    colourAt = (cell) => colourOf(pixels.pixels[cell] ?? 0);
    opaque = () => true;
  } else {
    const { rgba } = pixels;
    opaque = (cell) => rgba[cell * CHANNELS + RGB] === OPAQUE;
    for (let cell = 0; cell < slots.length; cell++) {
      const slot = opaque(cell) ? byColour.get(rgbAt(rgba, cell * CHANNELS)) : undefined;
      slots[cell] = slot ?? UNRECOGNISED;
    }
    colourAt = (cell) => rgbAt(rgba, cell * CHANNELS);
  }
  joinNeighbours(slots, width, height, opaque);
  const strange = strangeCounter();
  for (let cell = 0; cell < slots.length; cell++) {
    if (slots[cell] === UNRECOGNISED) strange.add(colourAt(cell));
  }
  return planOfSlots({ width, height }, slots, legend, strange.commonest());
}

/** The plan of the legend slots `slots` holds, its names only the materials it holds. */
function planOfSlots(
  size: CellSize,
  slots: Uint8Array,
  legend: readonly PictureColour[],
  strangeColours: readonly StrangeColour[],
): PicturePlan | PictureRefusal {
  const perSlot = new Uint32Array(legend.length);
  let unrecognised = 0;
  for (const slot of slots) {
    if (slot === UNRECOGNISED) unrecognised++;
    else perSlot[slot] = (perSlot[slot] ?? 0) + 1;
  }
  if (unrecognised === slots.length) return { refused: 'noLegendColour' };
  const nameOfSlot = new Uint8Array(legend.length).fill(UNRECOGNISED);
  const names: string[] = [];
  const counts: number[] = [];
  for (const [slot, row] of legend.entries()) {
    const cells = perSlot[slot] ?? 0;
    if (cells === 0) continue;
    nameOfSlot[slot] = names.push(row.material) - 1;
    counts.push(cells);
  }
  for (let cell = 0; cell < slots.length; cell++) {
    const slot = slots[cell] ?? UNRECOGNISED;
    if (slot !== UNRECOGNISED) slots[cell] = nameOfSlot[slot] ?? UNRECOGNISED;
  }
  return { size, names, cells: slots, counts, unrecognised, strangeColours };
}

/**
 * `plan` stretched over `size` cells, each cell taking the ground of the cell of `plan` its middle
 * falls in, so a picture of any size lays a map of the size the author chose. Each axis stretches on
 * its own. That the original editor stretches a plan picture over the size typed in its dialog is a
 * guess from a community pack of plans named for other sizes than their own (a 300 x 150 picture
 * named 440 x 300); unconfirmed against the running original.
 */
export function stretchedPlan(plan: GroundPlan, size: CellSize): GroundPlan {
  const { width, height } = size;
  if (width === plan.size.width && height === plan.size.height) return plan;
  const columns = Array.from({ length: width }, (_, column) =>
    Math.floor(((column + HALF_CELL) * plan.size.width) / width),
  );
  const cells = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const from = Math.floor(((row + HALF_CELL) * plan.size.height) / height) * plan.size.width;
    for (let column = 0; column < width; column++)
      cells[row * width + column] = plan.cells[from + (columns[column] ?? 0)] ?? 0;
  }
  return { size, names: plan.names, cells };
}

/** The ground `plan` lays, its cells of a strange colour of the material `fallback`. */
export function groundPlanOf(plan: PicturePlan, fallback: string): GroundPlan {
  if (plan.unrecognised === 0) return { size: plan.size, names: plan.names, cells: plan.cells };
  const held = plan.names.indexOf(fallback);
  const names = held === -1 ? [...plan.names, fallback] : plan.names;
  const fill = held === -1 ? names.length - 1 : held;
  const cells = plan.cells.map((index) => (index === UNRECOGNISED ? fill : index));
  return { size: plan.size, names, cells };
}
