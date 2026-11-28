import type { EditorMessages } from '../../../i18n/editor/index.js';

/** The view bar's layers (UI.md "View layers"), apart from their drawing so the bar's DOM needs no Pixi.
 *  In the bar's order, the ones an author reads most first, so a top bar short of room keeps them on
 *  it and lists the rest. */
export const VIEW_LAYERS = [
  'heights',
  'walk',
  'grid',
  'flat',
  'starts',
  'occupied',
  'owners',
  'amounts',
  'tints',
] as const;
export type ViewLayerId = (typeof VIEW_LAYERS)[number];

/** The layers that colour the ground, of which one is on at a time: switching one on switches its
 *  partner off. */
export const GROUND_WASH_PARTNER: Readonly<Partial<Record<ViewLayerId, ViewLayerId>>> = {
  walk: 'starts',
  starts: 'walk',
};

/** The layers that read single hexes: while one is on, the hex under the cursor is outlined. */
export const HEX_LAYERS: ReadonlySet<ViewLayerId> = new Set(['grid', 'walk', 'occupied']);

/** „Siatka” and „Zajęte hexy” draw no outline below this zoom: a hex is then under 12 px wide (34 px ×
 *  35 %). An editor design value. */
export const GRID_FROM_ZOOM = 0.35;
/** „Wysokości” numbers its cells from this zoom. An editor design value. */
export const HEIGHT_NUMBERS_FROM_ZOOM = 1.5;
/** „Chodzenie i budowa” marks inside a hex from the grid's zoom, a hex 12 px wide, since under it only
 *  the colour carries the state. An editor design value. */
export const HEX_MARKS_FROM_ZOOM = GRID_FROM_ZOOM;
/** „Zasoby złóż” writes its numbers from this zoom, where a crowded deposit field still reads. An editor
 *  design value. */
export const AMOUNTS_FROM_ZOOM = 0.5;
/** „Barwy” marks a cell from the grid's zoom, a hex 12 px wide. An editor design value. */
export const TINT_MARKS_FROM_ZOOM = GRID_FROM_ZOOM;
/** „Właściciele” writes the owner's number in a pennant from this zoom. An editor design value. */
export const OWNER_NUMBERS_FROM_ZOOM = 0.5;

/** The zoom from which a layer draws its outlines, marks or numbers, which its tooltip names and its
 *  legend says while the view is farther out. */
export const DRAWS_FROM_ZOOM: Readonly<Partial<Record<ViewLayerId, number>>> = {
  grid: GRID_FROM_ZOOM,
  heights: HEIGHT_NUMBERS_FROM_ZOOM,
  amounts: AMOUNTS_FROM_ZOOM,
  tints: TINT_MARKS_FROM_ZOOM,
  walk: HEX_MARKS_FROM_ZOOM,
  occupied: GRID_FROM_ZOOM,
  owners: OWNER_NUMBERS_FROM_ZOOM,
};

/** A legend row's sign, named as its words are. */
export type LegendSign = keyof EditorMessages['shell']['legend'];

/** Each layer's legend rows, in order (UI.md "View layers"). */
export const LEGEND_ROWS: Readonly<Record<ViewLayerId, readonly LegendSign[]>> = {
  grid: ['grid'],
  heights: ['heights'],
  amounts: ['amounts'],
  tints: ['tinted'],
  walk: ['build', 'walk', 'blocked', 'water'],
  occupied: ['blocks', 'holds'],
  owners: ['owner', 'nobody'],
  starts: ['ring'],
  flat: ['flat'],
};

/** „Wysokości”'s ramp from the land's low end to its high end, its stops evenly apart: matplotlib's
 *  "plasma" colour map (Nathaniel J. Smith and Stéfan van der Walt, released as CC0) from a tenth of
 *  the way on, violet through red to yellow. Its lightness only rises, so it reads under the common
 *  colour-vision deficiencies too, its hues are none of the ground's, and its darkest end keeps clear
 *  of the water's blue. Washed over the ground at `HEIGHT_WASH_ALPHA`, an editor design value. */
export const HEIGHT_RAMP: readonly number[] = [
  0x46039f, 0x7201a8, 0x9c179e, 0xbd3786, 0xd8576b, 0xed7953, 0xfb9f3a, 0xfdca26, 0xf0f921,
];
export const HEIGHT_WASH_ALPHA = 0.6;

/** „Rodzaje podłoża”'s rows once a cell of the map was fixed by hand, in place of its own. */
export const HAND_FIXED_ROWS: readonly LegendSign[] = ['picked'];

/** A colour as `0xRRGGBB` with its opacity. */
export interface Wash {
  readonly colour: number;
  readonly alpha: number;
}

/** The washes of „Chodzenie i budowa”'s three land states (UI.md "View layers"), drawn over the
 *  sprites: they differ in lightness as well as hue, so they part under deuteranopia and protanopia too,
 *  and water keeps no wash. Editor design values, read by the layer and by the legend's signs. */
export const HEX_WASH: Readonly<Record<'build' | 'walk' | 'blocked', Wash>> = {
  build: { colour: 0x35c759, alpha: 0.42 },
  walk: { colour: 0xffd21f, alpha: 0.55 },
  blocked: { colour: 0xc4161c, alpha: 0.68 },
};
/** „Zajęte hexy”'s outline: the pale of the game's build preview over a dark line. */
export const TAKEN_RIM = 0xfff4d0;
