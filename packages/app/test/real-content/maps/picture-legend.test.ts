import { groundRules, pictureLegend } from '@open-northland/editor/terrain';
import { describe, expect, it } from 'vitest';
import { conversionViewUnderTest, hasRealIr, transitionRecordsUnderTest } from '../helpers.js';

describe.runIf(hasRealIr())('the legend of a map picture', () => {
  it('gives every ground a tool paints a colour, so a picture can lay each of them', () => {
    const rules = groundRules(conversionViewUnderTest(), transitionRecordsUnderTest());
    const legend = new Set(pictureLegend(rules).map(({ material }) => material));
    const painted = rules.materials.filter(({ tool }) => tool !== null).map(({ name }) => name);
    expect(painted.filter((material) => !legend.has(material))).toEqual([]);
  });
});
