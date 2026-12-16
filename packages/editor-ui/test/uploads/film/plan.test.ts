import { describe, expect, it } from 'vitest';
import {
  filmSides,
  filmVideoBitrate,
  longestFilmSeconds,
  lowerVideoBitrate,
  readsAsTruncated,
} from '../../../src/uploads/film/plan.js';

describe('a film’s sides', () => {
  it('fits a picture inside 854x480 with its aspect, never enlarged, each side even', () => {
    const cases = [
      [
        { width: 1920, height: 1080 },
        { width: 854, height: 480 },
      ],
      [
        { width: 3840, height: 2160 },
        { width: 854, height: 480 },
      ],
      // A phone recording turned upright.
      [
        { width: 1080, height: 1920 },
        { width: 270, height: 480 },
      ],
      [
        { width: 1440, height: 1080 },
        { width: 640, height: 480 },
      ],
      [
        { width: 320, height: 240 },
        { width: 320, height: 240 },
      ],
      // Odd sides round down to even rather than past the source.
      [
        { width: 321, height: 241 },
        { width: 320, height: 240 },
      ],
      [
        { width: 1, height: 1 },
        { width: 2, height: 2 },
      ],
    ] as const;
    for (const [display, stored] of cases) expect(filmSides(display)).toEqual(stored);
  });
});

describe('a film’s bitrate', () => {
  // 32 MiB filled to 95 %: 255,013,683 bits, less 80 kbit/s of sound.
  it('keeps the film rate while the length leaves room, then lowers it to fit the cap', () => {
    expect(filmVideoBitrate(30, true)).toBe(1_000_000);
    expect(filmVideoBitrate(300, true)).toBe(770_045);
    expect(filmVideoBitrate(300, false)).toBe(850_045);
  });

  it('refuses a film that fits only under the lowest rate, and names the longest that fits', () => {
    expect(filmVideoBitrate(1200, true)).toBeNull();
    expect(longestFilmSeconds(true)).toBeCloseTo(910.76, 2);
    expect(filmVideoBitrate(910, true)).toBe(200_234);
  });

  it('encodes again by as much lower as the first encoding overshot', () => {
    const overshot = 36 * 1024 * 1024;
    expect(lowerVideoBitrate(770_045, true, overshot)).toBe(562_256);
    expect(lowerVideoBitrate(210_000, true, overshot)).toBeNull();
  });
});

describe('a cut source', () => {
  it('reads as truncated when its declared length stands over a second from its media', () => {
    expect(readsAsTruncated(60, 29.7)).toBe(true);
    expect(readsAsTruncated(15, 15.4)).toBe(false);
    expect(readsAsTruncated(null, 12)).toBe(false);
  });
});
