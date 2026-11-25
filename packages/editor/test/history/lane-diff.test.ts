import { describe, expect, it } from 'vitest';
import { recordLanes } from '../../src/history/lane-diff.js';

describe('lane diff', () => {
  it('reverts and reapplies every lane an edit wrote, overlapping writes included', () => {
    const materials = Uint8Array.from([1, 1, 1, 1, 1, 1]);
    const ground = Uint16Array.from([300, 300, 300, 300, 300, 300]);
    const recorder = recordLanes();
    recorder.set(materials, 4, 2);
    recorder.set(materials, 1, 2);
    recorder.set(materials, 4, 3);
    recorder.keep(ground, 2, 5);
    ground.set([700, 701, 702], 2);

    const diff = recorder.finish();
    diff?.revert();
    expect(Array.from(materials)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(Array.from(ground)).toEqual([300, 300, 300, 300, 300, 300]);
    diff?.apply();
    expect(Array.from(materials)).toEqual([1, 2, 1, 1, 3, 1]);
    expect(Array.from(ground)).toEqual([300, 300, 700, 701, 702, 300]);
  });

  it('stores the changed cells as index runs in any write order, and nothing when every value came back', () => {
    const CELLS = 1_000_000;
    const CHANGED = 5;
    const lane = new Uint8Array(CELLS);
    const recorder = recordLanes();
    for (let i = CHANGED - 1; i >= 0; i -= 1) recorder.set(lane, CELLS / 2 + i, 1);
    recorder.set(lane, 0, 0);
    expect(recorder.finish()?.bytes).toBeLessThan(CHANGED * Uint32Array.BYTES_PER_ELEMENT);

    const undone = recordLanes();
    undone.set(lane, 7, 4);
    undone.set(lane, 7, 0);
    expect(undone.finish()).toBeNull();
  });
});
