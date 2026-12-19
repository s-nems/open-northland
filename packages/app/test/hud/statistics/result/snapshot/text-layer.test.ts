import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  everyCellMarked,
  FACE_WAIT_MS,
  nearestFace,
  probeChar,
  waitUntil,
} from '../../../../../src/hud/statistics/result/snapshot/text-layer.js';

const MEDIUM = { weights: [500, 500] } as const;
const BOLD = { weights: [700, 700] } as const;
const LATIN = { ranges: [[0x00, 0xff]] } as const;
const HAN = { ranges: [[0x4e00, 0x9fff]] } as const;
const RGBA = 4;

/** A row of `cells` squares of side `cell`, the squares of `marked` holding one opaque pixel. */
function probeRow(cell: number, cells: number, marked: readonly number[]): Uint8ClampedArray {
  const width = cell * cells;
  const pixels = new Uint8ClampedArray(width * cell * RGBA);
  for (const index of marked) pixels[((cell - 1) * width + index * cell) * RGBA + RGBA - 1] = 255;
  return pixels;
}

describe('snapshot text layer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sets a semibold run in the bold face when medium and bold are as near, whatever their order', () => {
    expect(nearestFace([MEDIUM, BOLD], 600)).toBe(BOLD);
    expect(nearestFace([BOLD, MEDIUM], 600)).toBe(BOLD);
    expect(nearestFace([MEDIUM, BOLD], 520)).toBe(MEDIUM);
    expect(nearestFace([], 600)).toBeUndefined();
  });

  it('probes a face by a marking character of the runs, also one used for a space alone', () => {
    expect(probeChar(HAN, [{ text: 'Bjorn 维京' }])).toBe('维');
    expect(probeChar(LATIN, [{ text: ' 维京 7' }])).toBe('7');
    expect(probeChar(LATIN, [{ text: ' 维京' }])).toBe('!');
    expect(probeChar({ ranges: [[0x20, 0x20]] }, [{ text: ' ' }])).toBe('');
  });

  it('holds the picture back while any one probe is unmarked', () => {
    expect(everyCellMarked(probeRow(4, 3, [0, 1, 2]), 12, 4, 3)).toBe(true);
    expect(everyCellMarked(probeRow(4, 3, [0, 2]), 12, 4, 3)).toBe(false);
    expect(everyCellMarked(probeRow(4, 3, [0, 1]), 12, 4, 2)).toBe(true);
  });

  it('waits through looks that stay unready, and gives up only after its limit', async () => {
    vi.useFakeTimers();
    let looks = 0;
    const late = waitUntil(() => ++looks > 20);
    await vi.runAllTimersAsync();
    expect(await late).toBe(true);
    expect(looks).toBe(21);

    const start = Date.now();
    const never = waitUntil(() => false);
    await vi.runAllTimersAsync();
    expect(await never).toBe(false);
    expect(Date.now() - start).toBeGreaterThanOrEqual(FACE_WAIT_MS);
  });
});
