import { FLOW_METRICS, type FlowZoom } from './layout.js';

/**
 * The author's zoom of the board, one number: a card's width on screen over a row's at its natural
 * size, so 1 shows the rows as they are drawn and a card keeps its width on screen where the level
 * changes. Editor design values: the least and the largest zoom, and the zooms from which rows take
 * the place of the overview's bars and full cards the place of rows, each where its text still reads.
 */
export const FLOW_SCALE = { least: 0.15, rows: 0.65, cards: 1.1, most: 1.8 } as const;

/** Rows at their natural size: where the window first opens and Ctrl + 0 returns. */
export const NATURAL_SCALE = 1;

/** The factor a press of − or +, an arrow key on the slider or Ctrl with − or + zooms by, an editor
 *  design value. */
const ZOOM_STEP = 1.25;

interface LevelPart {
  readonly zoom: FlowZoom;
  readonly from: number;
  readonly to: number;
}

/** Each level's part of the zoom, from the farthest. */
const LEVEL_PARTS: readonly [LevelPart, ...LevelPart[]] = [
  { zoom: 'overview', from: FLOW_SCALE.least, to: FLOW_SCALE.rows },
  { zoom: 'compact', from: FLOW_SCALE.rows, to: FLOW_SCALE.cards },
  { zoom: 'full', from: FLOW_SCALE.cards, to: FLOW_SCALE.most },
];

export const clampScale = (scale: number): number =>
  Math.min(FLOW_SCALE.most, Math.max(FLOW_SCALE.least, scale));

/** The last level's part whose start `reached` passes, with its place among the parts. */
function lastPart(reached: (part: LevelPart, at: number) => boolean): {
  readonly part: LevelPart;
  readonly at: number;
} {
  let found = { part: LEVEL_PARTS[0], at: 0 };
  for (const [at, part] of LEVEL_PARTS.entries()) if (reached(part, at)) found = { part, at };
  return found;
}

/** The level `scale` shows. */
export const levelAt = (scale: number): FlowZoom => lastPart((part) => scale >= part.from).part.zoom;

/** The factor the board of `scale`'s level is drawn at, so its cards stand as wide on screen as rows
 *  of `scale` would. */
export const boardScale = (scale: number): number =>
  (scale * FLOW_METRICS.compact.cardWidth) / FLOW_METRICS[levelAt(scale)].cardWidth;

/** `scale` one step in (1) or out (-1). */
export const steppedScale = (scale: number, direction: 1 | -1): number =>
  clampScale(direction > 0 ? scale * ZOOM_STEP : scale / ZOOM_STEP);

/** The slider's steps per level: every level takes an equal part of the slider, along which the zoom
 *  grows by one factor a step. An editor design value. */
const SLIDER_PART = 100;
export const SLIDER_STEPS = LEVEL_PARTS.length * SLIDER_PART;

/** Where `scale` stands on the slider, from 0 to `SLIDER_STEPS`. */
export function sliderPosition(scale: number): number {
  const clamped = clampScale(scale);
  const { part, at } = lastPart((each) => clamped >= each.from);
  return SLIDER_PART * (at + Math.log(clamped / part.from) / Math.log(part.to / part.from));
}

/** The zoom at `position` of the slider. */
export function sliderScale(position: number): number {
  const steps = Math.min(SLIDER_STEPS, Math.max(0, position)) / SLIDER_PART;
  const { part, at } = lastPart((_, each) => steps >= each);
  return clampScale(part.from * (part.to / part.from) ** (steps - at));
}
