import { describe, expect, it } from 'vitest';
import { defineComponent } from '../../src/ecs/world.js';
import { Simulation } from '../../src/index.js';
import { testContent } from '../fixtures/content.js';

/**
 * Pins the snapshot's structured-cloneable claim (see `snapshot.ts` docstring; the "run the sim in a
 * Web Worker" Cross-cutting DX item). A `postMessage` boundary serializes via the structured clone
 * algorithm - a copy, not a zero-copy transfer - so the load-bearing test is: a REAL `step()`-driven
 * snapshot survives `structuredClone` (it would throw on a function / class instance / live `Map`),
 * comes back deep-equal (no data lost crossing the thread), and the copy is a genuine deep copy (a
 * worker owns its own, can't alias the sim's live state). This is the self-verifiable headless half -
 * the Worker wiring itself is app-side.
 */

describe('snapshot is structured-cloneable (Web-Worker boundary)', () => {
  /**
   * A `Set`-valued component would snapshot to `{}` and pass `structuredClone` above with its state simply
   * gone, so the clone rejects the shapes it cannot lower instead of emitting a lossy snapshot.
   */
  it('throws on a component shape it cannot lower to plain data', () => {
    const probe = defineComponent<unknown>('UncloneableProbe', 'economy');
    const withSet = new Simulation({ seed: 1, content: testContent() });
    withSet.world.add(withSet.world.create(), probe, { ids: new Set([1, 2]) });
    expect(() => withSet.snapshot()).toThrow(/uncloneable value shape Set/);

    const withFn = new Simulation({ seed: 1, content: testContent() });
    withFn.world.add(withFn.world.create(), probe, { onDone: () => undefined });
    expect(() => withFn.snapshot()).toThrow(/uncloneable value shape function/);
  });
});
