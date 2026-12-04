import { describe, expect, it } from 'vitest';
import { FLOW_METRICS } from '../../../../../src/editor/stages/rules/flow/layout.js';
import {
  boardScale,
  FLOW_SCALE,
  levelAt,
  NATURAL_SCALE,
  SLIDER_STEPS,
  sliderPosition,
  sliderScale,
  steppedScale,
} from '../../../../../src/editor/stages/rules/flow/scale.js';

/** A zoom a hair below `scale`. */
const below = (scale: number) => scale * (1 - Number.EPSILON * 8);
/** A card's width on screen at `scale`. */
const cardOnScreen = (scale: number) => FLOW_METRICS[levelAt(scale)].cardWidth * boardScale(scale);

describe('the flow zoom', () => {
  it('shows the overview, then rows, then full cards as it nears, rows at their size at 100%', () => {
    expect(levelAt(FLOW_SCALE.least)).toBe('overview');
    expect(levelAt(below(FLOW_SCALE.rows))).toBe('overview');
    expect(levelAt(FLOW_SCALE.rows)).toBe('compact');
    expect(levelAt(below(FLOW_SCALE.cards))).toBe('compact');
    expect(levelAt(FLOW_SCALE.cards)).toBe('full');
    expect(levelAt(FLOW_SCALE.most)).toBe('full');
    expect([levelAt(NATURAL_SCALE), boardScale(NATURAL_SCALE)]).toEqual(['compact', 1]);
  });

  it('keeps a card as wide on screen where the level changes', () => {
    for (const threshold of [FLOW_SCALE.rows, FLOW_SCALE.cards])
      expect(cardOnScreen(threshold)).toBeCloseTo(cardOnScreen(below(threshold)));
  });

  it('gives each level a third of the slider and steps within the bounds', () => {
    expect(sliderScale(0)).toBe(FLOW_SCALE.least);
    expect(sliderScale(SLIDER_STEPS)).toBe(FLOW_SCALE.most);
    expect(sliderPosition(FLOW_SCALE.rows)).toBeCloseTo(SLIDER_STEPS / 3);
    expect(sliderPosition(FLOW_SCALE.cards)).toBeCloseTo((SLIDER_STEPS * 2) / 3);
    expect(sliderScale(sliderPosition(NATURAL_SCALE))).toBeCloseTo(NATURAL_SCALE);
    expect(steppedScale(FLOW_SCALE.most, 1)).toBe(FLOW_SCALE.most);
    expect(steppedScale(FLOW_SCALE.least, -1)).toBe(FLOW_SCALE.least);
    expect(steppedScale(steppedScale(NATURAL_SCALE, 1), -1)).toBeCloseTo(NATURAL_SCALE);
  });
});
