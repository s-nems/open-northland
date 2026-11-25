import { describe, expect, it } from 'vitest';
import { GROUND_LAND, GROUND_VOID, GROUND_WATER } from '../../../src/ground-lattice.js';
import { groundTable } from '../../../src/map-format/derive/ground.js';
import { GROUND_VIEW } from '../../support/ground.js';

describe('ground table', () => {
  it('reads a pattern’s kind, border and walking cost off its logic type', () => {
    const table = groundTable(GROUND_VIEW);
    expect(
      ['border', 'water', 'meadow', 'mountain', 'moor', 'lost'].map((name) => table.groundOf(name)),
    ).toEqual([
      { kind: GROUND_VOID, border: true, resistance: 0 },
      { kind: GROUND_WATER, border: false, resistance: 1 },
      { kind: GROUND_LAND, border: false, resistance: 2 },
      { kind: GROUND_LAND, border: false, resistance: 4 },
      { kind: GROUND_VOID, border: false, resistance: 3 },
      // A pattern the content lacks walks as land, as the collision treats it, at no cost.
      { kind: GROUND_LAND, border: false, resistance: 0 },
    ]);
  });
});
