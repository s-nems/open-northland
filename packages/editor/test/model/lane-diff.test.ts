import { describe, expect, it } from 'vitest';
import { recordLanes } from '../../src/model/lane-diff.js';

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
    diff?.revert();
    expect(Array.from(materials)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(Array.from(ground)).toEqual([300, 300, 300, 300, 300, 300]);
  });

  it('refuses to apply or revert twice in a row', () => {
    const lane = new Uint8Array(1);
    const recorder = recordLanes();
    recorder.set(lane, 0, 1);
    const diff = recorder.finish();
    expect(() => diff?.apply()).toThrow();
    diff?.revert();
    expect(() => diff?.revert()).toThrow();
  });

  it('joins a run across the recorder pages and restores a range kept over them', () => {
    const CELLS = 20_000;
    const FROM = 4090;
    const TO = 8200;
    const RUN_BYTES = 2 * Uint32Array.BYTES_PER_ELEMENT;
    const lane = new Uint16Array(CELLS).fill(7);
    const recorder = recordLanes();
    recorder.set(lane, CELLS - 1, 9);
    recorder.keep(lane, FROM, TO);
    lane.fill(8, FROM, TO);
    const diff = recorder.finish();
    expect(diff?.bytes).toBe(2 * RUN_BYTES + (TO - FROM + 1) * Uint16Array.BYTES_PER_ELEMENT);
    diff?.revert();
    expect(lane.every((value) => value === 7)).toBe(true);
  });

  it('keeps no diff when every written value came back', () => {
    const lane = new Uint8Array(8);
    const recorder = recordLanes();
    recorder.set(lane, 7, 4);
    recorder.set(lane, 7, 0);
    expect(recorder.finish()).toBeNull();
  });

  it('refuses a value the lane width cannot hold', () => {
    const lane = new Uint8Array(1);
    const recorder = recordLanes();
    for (const value of [256, -1, 1.5]) expect(() => recorder.set(lane, 0, value)).toThrow(RangeError);
    recorder.set(new Uint16Array(1), 0, 256);
    expect(lane[0]).toBe(0);
  });
});
