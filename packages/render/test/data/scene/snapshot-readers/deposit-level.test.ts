import { describe, expect, it } from 'vitest';
import { depositVisualLevel } from '../../../../src/data/scene/index.js';

describe('depositVisualLevel - the shrink-by-level fill bucket', () => {
  it('buckets remaining/initial into [1, levels]: full → levels, dregs → 1, exhausted → 0', () => {
    // 10 units over 5 levels is ~2 units per level, and ceil rounds a partial level up.
    expect(depositVisualLevel(10, 10, 5)).toBe(5); // full
    expect(depositVisualLevel(9, 10, 5)).toBe(5); // still reads full until a whole level is gone
    expect(depositVisualLevel(8, 10, 5)).toBe(4);
    expect(depositVisualLevel(2, 10, 5)).toBe(1);
    expect(depositVisualLevel(1, 10, 5)).toBe(1); // the dregs - one unit still shows a level
    expect(depositVisualLevel(0, 10, 5)).toBe(0); // exhausted (the node is then removed, so 0 never draws)
  });
});
