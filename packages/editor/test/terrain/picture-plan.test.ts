import { describe, expect, it } from 'vitest';
import { groundRules } from '../../src/terrain/ground-rules.js';
import {
  groundPlanOf,
  PICTURE_LEGEND,
  type PictureColour,
  type PicturePlan,
  pictureLegend,
  planPicture,
  stretchedPlan,
  UNRECOGNISED,
} from '../../src/terrain/picture-plan.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const MEADOW: PictureColour = { index: 4, colour: 0x5bb544, material: 'meadow green' };
const MUD: PictureColour = { index: 3, colour: 0x6e4520, material: 'mud 2x2' };
const LEGEND = [MEADOW, MUD];
const SIDE = 60;
const CELLS = SIDE * SIDE;
const RGB = 3;
const CHANNELS = 4;
const OPAQUE = 0xff;

/** A 256-entry palette, black but for `entries`. */
function palette(entries: Readonly<Record<number, number>>): Uint8Array {
  const bytes = new Uint8Array(0x100 * RGB);
  for (const [index, colour] of Object.entries(entries)) {
    bytes.set([(colour >> 16) & OPAQUE, (colour >> 8) & OPAQUE, colour & OPAQUE], Number(index) * RGB);
  }
  return bytes;
}

/** A palette index and a colour no legend row has. */
const STRANGE_INDEX = 9;
const GREY = 0x808080;
/** A cell well inside the picture. */
const CENTRE = (SIDE / 2) * SIDE + SIDE / 2;

/** Writes `value` on the 3 x 3 square of cells round `centre`. */
function square(cells: Uint8Array, centre: number, value: number): void {
  for (let row = -1; row <= 1; row++) cells.fill(value, centre + row * SIDE - 1, centre + row * SIDE + 2);
}

function paint(rgba: Uint8Array, cell: number, colour: number, alpha = OPAQUE): void {
  rgba.set([(colour >> 16) & OPAQUE, (colour >> 8) & OPAQUE, colour & OPAQUE, alpha], cell * CHANNELS);
}

/** An opaque picture whose cell `cell` has the colour `colourAt` gives. */
function rgbaOf(colourAt: (cell: number) => number): Uint8Array {
  const rgba = new Uint8Array(CELLS * CHANNELS);
  for (let cell = 0; cell < CELLS; cell++) paint(rgba, cell, colourAt(cell));
  return rgba;
}

function planned(result: ReturnType<typeof planPicture>): PicturePlan {
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}

describe('picture plan', () => {
  it('keeps the legend one row per index, colour and material, each a ground some tool paints', () => {
    const rows = PICTURE_LEGEND.length;
    expect(new Set(PICTURE_LEGEND.map((row) => row.index)).size).toBe(rows);
    expect(new Set(PICTURE_LEGEND.map((row) => row.colour)).size).toBe(rows);
    expect(new Set(PICTURE_LEGEND.map((row) => row.material)).size).toBe(rows);
    expect(rows).toBeLessThan(UNRECOGNISED);
    expect(pictureLegend(RULES).map((row) => row.material)).toEqual([
      'meadow green',
      'mud 2x2',
      'plaster 1x1',
      'mountain all',
      'misc',
      'water shallow',
    ]);
  });

  it('reads a palette picture by its index where its colour is none of the legend, as the original did', () => {
    const pixels = new Uint8Array(CELLS).fill(MEADOW.index);
    pixels[1] = MUD.index;
    square(pixels, CENTRE, STRANGE_INDEX);
    const plan = planned(
      planPicture({ kind: 'indexed', width: SIDE, height: SIDE, pixels, palette: undefined }, LEGEND),
    );
    expect(plan.names).toEqual(['meadow green', 'mud 2x2']);
    expect(plan.counts).toEqual([CELLS - 2, 1]);
    expect([plan.cells[0], plan.cells[1], plan.cells[CENTRE], plan.cells[CENTRE + 1]]).toEqual([
      0,
      1,
      UNRECOGNISED,
      0,
    ]);
    expect(plan.strangeColours).toEqual([{ colour: null, cells: 1 }]);
  });

  it('reads a palette picture of a legend colour by colour alone, wherever its palette put them', () => {
    // A paint program that rebuilt the palette moved mud's colour to entry 4 and an unknown grey to 3,
    // which as an index alone would stand for mud.
    const pixels = new Uint8Array(CELLS).fill(MEADOW.index);
    square(pixels, CENTRE, MUD.index);
    const plan = planned(
      planPicture(
        {
          kind: 'indexed',
          width: SIDE,
          height: SIDE,
          pixels,
          palette: palette({ 4: MUD.colour, 3: GREY }),
        },
        LEGEND,
      ),
    );
    expect(plan.names).toEqual(['mud 2x2']);
    expect(plan.unrecognised).toBe(1);
    expect(plan.strangeColours).toEqual([{ colour: GREY, cells: 1 }]);
  });

  it('reads an RGBA picture by exact opaque colour, the commonest strangers first', () => {
    const rgba = rgbaOf(() => MUD.colour);
    paint(rgba, 0, MEADOW.colour, OPAQUE - 1);
    for (let row = -2; row <= 2; row++)
      for (let column = -2; column <= 2; column++) paint(rgba, CENTRE + row * SIDE + column, GREY);
    paint(rgba, 2, MEADOW.colour);
    const plan = planned(planPicture({ kind: 'rgba', width: SIDE, height: SIDE, rgba }, LEGEND));
    expect(plan.names).toEqual(['meadow green', 'mud 2x2']);
    // The grey square's rim joins the mud round it; its middle and the pixel that is not opaque do not.
    expect(plan.counts).toEqual([1, CELLS - 1 - 10]);
    expect(plan.strangeColours).toEqual([
      { colour: GREY, cells: 9 },
      { colour: MEADOW.colour, cells: 1 },
    ]);
  });

  it('gives a pixel a paint program blended between two grounds the ground most of its neighbours hold', () => {
    const half = SIDE / 2;
    const blend = 0x657f32;
    const rgba = rgbaOf((cell) => {
      const column = cell % SIDE;
      return column < half ? MEADOW.colour : column > half ? MUD.colour : blend;
    });
    const plan = planned(planPicture({ kind: 'rgba', width: SIDE, height: SIDE, rgba }, LEGEND));
    expect([plan.unrecognised, plan.strangeColours]).toEqual([0, []]);
    // Three neighbours of each ground: the tie goes to the legend's earlier row.
    expect(plan.counts).toEqual([(half + 1) * SIDE, (half - 1) * SIDE]);
  });

  it('refuses a side the editor refuses before reading a pixel, and a picture of no legend colour', () => {
    const tiny = {
      kind: 'indexed',
      width: 59,
      height: SIDE,
      pixels: new Uint8Array(0),
      palette: undefined,
    } as const;
    expect(planPicture(tiny, LEGEND)).toEqual({
      refused: 'side',
      why: 'tooSmall',
      size: { width: 59, height: SIDE },
    });
    const huge = { kind: 'rgba', width: SIDE, height: 1001, rgba: new Uint8Array(0) } as const;
    expect(planPicture(huge, LEGEND)).toMatchObject({ refused: 'side', why: 'tooLarge' });
    const photo = new Uint8Array(CELLS * CHANNELS).map((_, at) => (at % CHANNELS === RGB ? OPAQUE : at));
    expect(planPicture({ kind: 'rgba', width: SIDE, height: SIDE, rgba: photo }, LEGEND)).toEqual({
      refused: 'noLegendColour',
    });
  });

  it('gives the strange cells the fallback ground, named once', () => {
    const pixels = new Uint8Array(CELLS).fill(MUD.index);
    square(pixels, CENTRE, STRANGE_INDEX);
    const plan = planned(
      planPicture({ kind: 'indexed', width: SIDE, height: SIDE, pixels, palette: undefined }, LEGEND),
    );
    const meadow = groundPlanOf(plan, 'meadow green');
    expect(meadow.names).toEqual(['mud 2x2', 'meadow green']);
    expect([meadow.cells[CENTRE], meadow.cells[CENTRE + 1]]).toEqual([1, 0]);
    const mud = groundPlanOf(plan, 'mud 2x2');
    expect(mud.names).toEqual(['mud 2x2']);
    expect(mud.cells.every((index) => index === 0)).toBe(true);
  });
});

describe('a plan stretched over a size', () => {
  // Two columns, meadow then mud, over one row.
  const plan = {
    size: { width: 2, height: 1 },
    names: ['meadow green', 'mud 2x2'],
    cells: Uint8Array.from([0, 1]),
  };

  it('gives each cell the ground of the plan cell its middle falls in', () => {
    const stretched = stretchedPlan(plan, { width: 4, height: 3 });
    expect(stretched.size).toEqual({ width: 4, height: 3 });
    expect(stretched.names).toBe(plan.names);
    expect([...stretched.cells]).toEqual([0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]);
  });

  it('shrinks by the same rule and keeps a plan of the size asked for as it is', () => {
    expect([...stretchedPlan(plan, { width: 1, height: 1 }).cells]).toEqual([1]);
    expect(stretchedPlan(plan, plan.size)).toBe(plan);
  });
});
