import type { EditorMessages } from '../../../i18n/editor/index.js';

/** The view bar's layers (UI.md "View layers"), in the bar's order, apart from their drawing so the
 *  bar's DOM needs no Pixi. */
export const VIEW_LAYERS = ['grid', 'heights', 'walk', 'occupied', 'owners', 'flat'] as const;
export type ViewLayerId = (typeof VIEW_LAYERS)[number];

/** The layers that read single hexes: while one is on, the hex under the cursor is outlined. */
export const HEX_LAYERS: ReadonlySet<ViewLayerId> = new Set(['grid', 'walk', 'occupied']);

/** „Siatka” and „Zajęte hexy” draw no outline below this zoom: a hex is then under 12 px wide (34 px ×
 *  35 %). An editor design value. */
export const GRID_FROM_ZOOM = 0.35;
/** „Wysokości” numbers its cells from this zoom. An editor design value. */
export const HEIGHT_NUMBERS_FROM_ZOOM = 1.5;
/** „Chodzenie i budowa” marks inside a hex from this zoom, where a hex is 17 px wide. An editor design
 *  value. */
export const HEX_MARKS_FROM_ZOOM = 0.5;
/** „Właściciele” writes the owner's number in a pennant from this zoom. An editor design value. */
export const OWNER_NUMBERS_FROM_ZOOM = 0.5;

/** A legend row's sign, named as its words are. */
export type LegendSign = keyof EditorMessages['shell']['legend'];

/** Each layer's legend rows, in order (UI.md "View layers"). */
export const LEGEND_ROWS: Readonly<Record<ViewLayerId, readonly LegendSign[]>> = {
  grid: ['grid'],
  heights: ['heights'],
  walk: ['build', 'walk', 'blocked', 'water'],
  occupied: ['blocks', 'holds'],
  owners: ['owner', 'nobody'],
  flat: ['flat'],
};

/** A colour as `0xRRGGBB` with its opacity. */
export interface Wash {
  readonly colour: number;
  readonly alpha: number;
}

/** The washes of „Chodzenie i budowa”'s three land states (UI.md "View layers"): they differ in
 *  lightness as well as hue, and water keeps no wash. Editor design values, read by the layer and by the
 *  legend's signs. */
export const HEX_WASH: Readonly<Record<'build' | 'walk' | 'blocked', Wash>> = {
  build: { colour: 0x9be8a0, alpha: 0.3 },
  walk: { colour: 0xf2c14e, alpha: 0.45 },
  blocked: { colour: 0xb3261e, alpha: 0.6 },
};
/** „Zajęte hexy”'s outline: the pale of the game's build preview over a dark line. */
export const TAKEN_RIM = 0xfff4d0;
