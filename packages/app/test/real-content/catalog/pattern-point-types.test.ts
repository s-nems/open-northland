import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

/** `transitions.cif` spells families and groups in another letter case than their readers
 *  (`Road` against a transition's `road`, `DesertBrown all` against a pattern's `desertBrown all`). */
const foldCase = (text: string): string => text.toLowerCase();

describe.runIf(hasRealIr())('terrain point types of the real IR', () => {
  it('every transition overlay names a point type', async () => {
    const { real } = await loadContentUnderTest();
    const names = new Set(real.gfxPatternPointTypes.map((pointType) => foldCase(pointType.name)));
    expect(real.gfxPatternTransitions.length).toBeGreaterThan(0);
    for (const transition of real.gfxPatternTransitions) {
      expect(transition.pointType, transition.editName).toBeDefined();
      if (transition.pointType === undefined) continue;
      expect(names, transition.editName).toContain(foldCase(transition.pointType));
    }
  });

  it("every point type's pattern group is an edit group of some pattern", async () => {
    const { real } = await loadContentUnderTest();
    const groups = new Set(real.gfxPatterns.flatMap((pattern) => pattern.editGroups.map(foldCase)));
    expect(real.gfxPatternPointTypes.length).toBeGreaterThan(0);
    for (const pointType of real.gfxPatternPointTypes) {
      expect(groups, pointType.name).toContain(foldCase(pointType.patternGroup));
    }
  });
});
