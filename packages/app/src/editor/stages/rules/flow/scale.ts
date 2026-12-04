import type { FlowLevel } from './layout.js';

/** The author's zoom of the board, a magnification of whichever level shows: 1 draws the level at its
 *  natural size. Editor design values: the least and the largest zoom. */
export const FLOW_SCALE = { least: 0.3, most: 2 } as const;

/** Every level at its natural size: where the window first opens and Ctrl + 0 returns. */
export const NATURAL_SCALE = 1;

/** The factor a press of − or +, an arrow key on the slider or Ctrl with − or + zooms by, an editor
 *  design value. */
const ZOOM_STEP = 1.25;

/** The factor the overview's board is drawn at besides the zoom: its bars stand where the rows do, so
 *  at 1 a script of about 500 rules in 6 columns mostly fits a large window. An editor design value. */
const OVERVIEW_BASE = 0.3;

export const clampScale = (scale: number): number =>
  Math.min(FLOW_SCALE.most, Math.max(FLOW_SCALE.least, scale));

/** The factor the board of `level` is drawn at for the zoom `scale`. */
export const boardScale = (scale: number, level: FlowLevel): number =>
  level === 'overview' ? scale * OVERVIEW_BASE : scale;

/** `scale` one step in (1) or out (-1). */
export const steppedScale = (scale: number, direction: 1 | -1): number =>
  clampScale(direction > 0 ? scale * ZOOM_STEP : scale / ZOOM_STEP);

/** The slider's steps from the least zoom to the largest, along which the zoom grows by one factor a
 *  step. An editor design value. */
export const SLIDER_STEPS = 300;
/** The zoom's growth from one end of the slider to the other. */
const RANGE = FLOW_SCALE.most / FLOW_SCALE.least;

/** Where `scale` stands on the slider, from 0 to `SLIDER_STEPS`. */
export const sliderPosition = (scale: number): number =>
  (SLIDER_STEPS * Math.log(clampScale(scale) / FLOW_SCALE.least)) / Math.log(RANGE);

/** The zoom at `position` of the slider. */
export function sliderScale(position: number): number {
  const along = Math.min(SLIDER_STEPS, Math.max(0, position)) / SLIDER_STEPS;
  return clampScale(FLOW_SCALE.least * RANGE ** along);
}
