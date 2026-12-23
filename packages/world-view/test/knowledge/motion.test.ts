import * as atlasSheet from '@open-northland/content/atlas-sheet/index';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { ColouredPages, layoutFilm } from '../../src/knowledge/motion.js';

const frame = (x: number, offsetX: number, offsetY: number, width = 4, height = 8) => ({
  bobId: 0,
  rect: { x, y: 0, width, height },
  offsetX,
  offsetY,
});

describe('layoutFilm', () => {
  it('keeps the figure on one origin across the clip', () => {
    const layout = layoutFilm([[frame(0, -2, -10), frame(10, 2, -8)]]);
    expect([layout.width, layout.height]).toEqual([8, 10]);
    expect(layout.steps.map((parts) => [parts[0]?.x, parts[0]?.y])).toEqual([
      [0, 0],
      [4, 2],
    ]);
  });
});

describe('ColouredPages', () => {
  const IDLE_MS = 20_000;
  const sheet = { image: 'sheet.png', palette: 'skin' } as unknown as atlasSheet.AtlasSheetRef;
  let close: ReturnType<typeof vi.fn>;
  let decode: MockInstance<typeof atlasSheet.palettedSheetBitmap>;

  beforeEach(() => {
    vi.useFakeTimers();
    close = vi.fn();
    // Spies, not `vi.mock`: another file may have loaded these modules first.
    vi.spyOn(atlasSheet, 'pictureSheetUrl').mockReturnValue(null);
    decode = vi
      .spyOn(atlasSheet, 'palettedSheetBitmap')
      .mockImplementation(() => Promise.resolve({ close } as unknown as ImageBitmap));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('decodes a page once for every film drawing it, and closes it only after the last one idles', async () => {
    const pages = new ColouredPages();
    const first = pages.acquire(sheet);
    pages.acquire(sheet);
    expect(decode).toHaveBeenCalledOnce();
    pages.release(first.key);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(close).not.toHaveBeenCalled();
    pages.release(first.key);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(close).toHaveBeenCalledOnce();
    pages.acquire(sheet);
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it('forgets a page that failed to load, so the next film tries again', async () => {
    decode.mockImplementationOnce(() => Promise.reject(new Error('gone')));
    const pages = new ColouredPages();
    await expect(pages.acquire(sheet).bitmap).rejects.toThrow('gone');
    pages.acquire(sheet);
    expect(decode).toHaveBeenCalledTimes(2);
  });
});
