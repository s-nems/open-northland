import { describe, expect, it } from 'vitest';
import { palisadeScene } from '../../../src/scenes/construction/palisade.js';
import { createSceneSim } from '../../../src/scenes/runtime.js';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

/** Real content's short sword house column is far lower than the sandbox catalog's, so the commanded
 *  breach takes 75 blows instead of 15; the scene's scripted hold-fire and move ticks must still wait
 *  for the wall to fall and the raider to cross while the gate is closed. */

describe.runIf(hasRealIr())('palisade on real content', () => {
  it('fells the commanded segment before the soldier crosses the closed gate', {
    timeout: 60_000,
  }, async () => {
    const { merge } = await loadContentUnderTest();
    const sim = createSceneSim(palisadeScene, { content: merge.content });
    sim.run(palisadeScene.runTicks);
    for (const check of palisadeScene.checks) expect(check.predicate(sim), check.label).toBe(true);
  });
});
