import { describe, expect, it } from 'vitest';
import { groundRules } from '../../src/terrain/ground-rules.js';
import {
  groundPlanOf,
  PICTURE_LEGEND,
  type PictureColour,
  type PicturePlan,
  pictureLegend,
  planPicture,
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
    pixels[2] = 9;
    const plan = planned(
      planPicture({ kind: 'indexed', width: SIDE, height: SIDE, pixels, palette: undefined }, LEGEND),
    );
    expect(plan.names).toEqual(['meadow green', 'mud 2x2']);
    expect(plan.counts).toEqual([CELLS - 2, 1]);
    expect([...plan.cells.subarray(0, 3)]).toEqual([0, 1, UNRECOGNISED]);
    expect(plan.strangeColours).toEqual([{ colour: null, cells: 1 }]);
  });

  it('reads a palette picture of a legend colour by colour alone, wherever its palette put them', () => {
    // A paint program that rebuilt the palette moved mud's colour to entry 4 and an unknown grey to 3,
    // which as an index alone would stand for mud.
    const pixels = new Uint8Array(CELLS).fill(MEADOW.index);
    pixels[0] = MUD.index;
    const plan = planned(
      planPicture(
        {
          kind: 'indexed',
          width: SIDE,
          height: SIDE,
          pixels,
          palette: palette({ 4: MUD.colour, 3: 0x808080 }),
        },
        LEGEND,
      ),
    );
    expect(plan.names).toEqual(['mud 2x2']);
    expect(plan.unrecognised).toBe(1);
    expect(plan.strangeColours).toEqual([{ colour: 0x808080, cells: 1 }]);
  });

  it('reads an RGBA picture by exact opaque colour, the commonest strangers first', () => {
    const rgba = new Uint8Array(CELLS * CHANNELS);
    const paint = (cell: number, colour: number, alpha = OPAQUE) =>
      rgba.set([(colour >> 16) & OPAQUE, (colour >> 8) & OPAQUE, colour & OPAQUE, alpha], cell * CHANNELS);
    for (let cell = 0; cell < CELLS; cell++) paint(cell, MUD.colour);
    paint(0, MEADOW.colour, OPAQUE - 1);
    paint(1, MEADOW.colour + 1);
    paint(2, MEADOW.colour + 1);
    paint(3, MEADOW.colour);
    const plan = planned(planPicture({ kind: 'rgba', width: SIDE, height: SIDE, rgba }, LEGEND));
    expect(plan.names).toEqual(['meadow green', 'mud 2x2']);
    expect(plan.counts).toEqual([1, CELLS - 4]);
    expect(plan.strangeColours).toEqual([
      { colour: MEADOW.colour + 1, cells: 2 },
      { colour: MEADOW.colour, cells: 1 },
    ]);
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
    pixels[0] = 9;
    const plan = planned(
      planPicture({ kind: 'indexed', width: SIDE, height: SIDE, pixels, palette: undefined }, LEGEND),
    );
    const meadow = groundPlanOf(plan, 'meadow green');
    expect(meadow.names).toEqual(['mud 2x2', 'meadow green']);
    expect([...meadow.cells.subarray(0, 2)]).toEqual([1, 0]);
    const mud = groundPlanOf(plan, 'mud 2x2');
    expect(mud.names).toEqual(['mud 2x2']);
    expect(mud.cells.every((index) => index === 0)).toBe(true);
  });
});
