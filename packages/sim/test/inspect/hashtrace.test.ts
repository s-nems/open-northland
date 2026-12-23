import { describe, expect, it } from 'vitest';
import { HashTrace } from '../../src/index.js';

/**
 * Tests for `HashTrace` - the per-tick hash (+ bounded snapshot) ring buffer that feeds the
 * "time-travel / replay inspector" (plan "Cross-cutting DX"). It is the "find tick N" half:
 * cheaply records `{tick, hash}` during a live run so two runs' divergence is detectable WITHOUT
 * re-replaying. `replay()` is the companion "jump to tick N" half. The oracle here is `hashState()`:
 * a real run feeds the trace its own per-tick hashes, and a diverging run is localized to the first
 * mismatching tick - exactly the inspector's "hash diverged at tick N".
 */

describe('HashTrace', () => {
  describe('ring wrap', () => {
    const CAPACITY = 5;
    /** Enough records to wrap the ring several times and leave its head mid-array. */
    const RECORDS = CAPACITY * 3 + 2;

    it('keeps its capacity and an ascending list after several wraps', () => {
      const trace = new HashTrace({ hashCapacity: CAPACITY });
      for (let t = 1; t <= RECORDS; t++) {
        trace.record(t, `h${t}`);
        expect(trace.size).toBe(Math.min(t, CAPACITY));
        const ticks = trace.list().map((e) => e.tick);
        expect(ticks).toEqual([...ticks].sort((x, y) => x - y));
        expect(trace.oldestTick).toBe(ticks[0]);
        expect(trace.newestTick).toBe(t);
      }
      const oldest = RECORDS - CAPACITY + 1;
      expect(trace.list().map((e) => e.tick)).toEqual(Array.from({ length: CAPACITY }, (_, i) => oldest + i));
    });
  });

  it('keeps only the most-recent snapshotCapacity snapshots (the heavy payload stays bounded)', () => {
    const trace = new HashTrace({ hashCapacity: 10, snapshotCapacity: 2 });
    const fakeSnap = (tick: number) => ({ tick, entities: [], events: [] });
    for (let t = 1; t <= 5; t++) trace.record(t, `h${t}`, fakeSnap(t));

    // All 5 hashes retained, but only the last 2 ticks keep their snapshot.
    expect(trace.size).toBe(5);
    expect(trace.at(5)?.snapshot?.tick).toBe(5);
    expect(trace.at(4)?.snapshot?.tick).toBe(4);
    expect(trace.at(3)?.snapshot).toBeUndefined(); // aged out of the snapshot window
    expect(trace.at(1)?.snapshot).toBeUndefined();
    expect(trace.at(3)?.hash).toBe('h3'); // ...but its hash is still here
  });
});
