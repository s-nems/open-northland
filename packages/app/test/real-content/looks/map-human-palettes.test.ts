import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';
import { realLoweredScripts } from '../real-map-world.js';

describe.runIf(hasRealIr())("a map's [misc_humangraphics] looks", () => {
  it('name only recipes the humanPalettes lane carries, across every map that writes one', () => {
    const lane = (rawIrUnderTest() as { humanPalettes: { recipes: { name: string }[] } }).humanPalettes;
    const recipes = new Set(lane.recipes.map((r) => r.name));
    const unknown: string[] = [];
    let rows = 0;
    for (const [file, { script }] of realLoweredScripts()) {
      for (const { recipe } of script.humanPalettes) {
        rows++;
        if (!recipes.has(recipe)) unknown.push(`${file}: ${recipe}`);
      }
    }
    expect(rows).toBeGreaterThan(0);
    expect(unknown).toEqual([]);
  });
});
