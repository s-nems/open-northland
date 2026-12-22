import { describe, expect, it } from 'vitest';
import { GroundDrop } from '../../../../../src/components/index.js';
import { Simulation } from '../../../../../src/index.js';
import { testContent } from '../../../../fixtures/content.js';
import {
  bindToFlag,
  grassMap,
  groundHeapWood,
  makeLooseTrunk,
  makeWoodcutter,
  placeFellableTree,
  runTicks,
  storeWood,
  TREE_WOOD_YIELD,
  WIDE_RADIUS,
} from './support.js';

describe('flag-bound gatherer - carries only what it dug (req 2)', () => {
  it('never touches a foreign loose pile over a full run - only its own tree reaches the flag', () => {
    const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(12, 1) });
    const gatherer = makeWoodcutter(sim, 0, 0);
    bindToFlag(sim, gatherer, 5, 0, WIDE_RADIUS);
    placeFellableTree(sim, 1, 0); // its own work, in radius
    const loose = makeLooseTrunk(sim, 8, 0, TREE_WOOD_YIELD); // in radius, but not its own - must be ignored

    const violations = runTicks(sim, 900);

    expect(groundHeapWood(sim)).toBe(TREE_WOOD_YIELD); // exactly its own tree's yield piled by the flag, no more
    expect(storeWood(sim, loose)).toBe(TREE_WOOD_YIELD); // the foreign pile is left in peace
    expect(sim.world.has(loose, GroundDrop)).toBe(true); // still an untouched, uncollected trunk
    expect(violations).toEqual([]);
  });
});
