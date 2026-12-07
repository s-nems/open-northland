import { describe, expect, it } from 'vitest';
import { DECODED_BYTES_PER_SAMPLE } from '../../../src/index.js';
import { MapRecordings } from '../../../src/web/engine/map-recordings.js';

/** Every test recording decodes to one mono clip of this many frames, so the budget counts in clips. */
const CLIP_FRAMES = 100;
const CLIP_BYTES = CLIP_FRAMES * DECODED_BYTES_PER_SAMPLE;
/** Room for one clip and a half: a second decoded clip pushes the oldest out. */
const BUDGET = CLIP_BYTES * 1.5;

function harness() {
  const loads: string[] = [];
  const waiting = new Map<string, () => void>();
  const recordings = new MapRecordings(
    { decode: async () => ({ length: CLIP_FRAMES, numberOfChannels: 1 }) as AudioBuffer },
    BUDGET,
  );
  const loader = (asset: string): Promise<Uint8Array> => {
    // `slow` decodes late on its first load only.
    const late = asset === 'slow' && !loads.includes(asset);
    loads.push(asset);
    if (!late) return Promise.resolve(new Uint8Array([1]));
    return new Promise((resolve) => waiting.set(asset, () => resolve(new Uint8Array([1]))));
  };
  recordings.setLoader(loader);
  return { recordings, loads, land: (asset: string) => waiting.get(asset)?.() };
}

describe('the map recordings kept for replay', () => {
  it('keeps a recording still decoding when later ones fill the budget, and counts it once it lands', async () => {
    const { recordings, loads, land } = harness();
    const slow = recordings.buffer('slow');
    await recordings.buffer('first');
    await recordings.buffer('second');
    land('slow');
    await slow;
    // The slow one is the newest decoded: kept, and the others went to make room.
    await recordings.buffer('slow');
    await recordings.buffer('second');
    expect(loads).toEqual(['slow', 'first', 'second', 'second']);
    // The count stayed true: `second` back in pushed the slow one out, so it loads again.
    await recordings.buffer('slow');
    expect(loads).toEqual(['slow', 'first', 'second', 'second', 'slow']);
  });

  it('drops a decode that lands after the map changed', async () => {
    const { recordings, loads, land } = harness();
    const slow = recordings.buffer('slow');
    recordings.setLoader(async (asset) => {
      loads.push(`next:${asset}`);
      return new Uint8Array([1]);
    });
    land('slow');
    await slow;
    await recordings.buffer('slow');
    expect(loads).toEqual(['slow', 'next:slow']);
  });
});
