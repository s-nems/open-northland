import { describe, expect, it } from 'vitest';
import {
  boardScale,
  FLOW_SCALE,
  NATURAL_SCALE,
  SLIDER_STEPS,
  sliderPosition,
  sliderScale,
  steppedScale,
} from '../../../../../src/editor/stages/rules/flow/scale.js';

describe('the flow zoom', () => {
  it('draws full cards and rows at the zoom itself and the overview smaller by one factor', () => {
    for (const scale of [FLOW_SCALE.least, NATURAL_SCALE, FLOW_SCALE.most]) {
      expect([boardScale(scale, 'full'), boardScale(scale, 'compact')]).toEqual([scale, scale]);
      expect(boardScale(scale, 'overview') / scale).toBeCloseTo(boardScale(NATURAL_SCALE, 'overview'));
    }
    expect(boardScale(NATURAL_SCALE, 'overview')).toBeLessThan(NATURAL_SCALE);
  });

  it('spreads the zoom evenly in ratio along the slider and steps within the bounds', () => {
    expect(sliderScale(0)).toBe(FLOW_SCALE.least);
    expect(sliderScale(SLIDER_STEPS)).toBe(FLOW_SCALE.most);
    expect(sliderScale(SLIDER_STEPS / 2)).toBeCloseTo(Math.sqrt(FLOW_SCALE.least * FLOW_SCALE.most));
    expect(sliderScale(sliderPosition(NATURAL_SCALE))).toBeCloseTo(NATURAL_SCALE);
    expect(steppedScale(FLOW_SCALE.most, 1)).toBe(FLOW_SCALE.most);
    expect(steppedScale(FLOW_SCALE.least, -1)).toBe(FLOW_SCALE.least);
    expect(steppedScale(steppedScale(NATURAL_SCALE, 1), -1)).toBeCloseTo(NATURAL_SCALE);
  });
});
