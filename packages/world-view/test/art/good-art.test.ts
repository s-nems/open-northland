import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoodIconSource, PresentationPack } from '../../src/presentation-pack.js';

const SHEET: GoodIconSource = {
  url: '/bobs/good-art-test.png',
  sheet: { width: 1008, height: 250 },
  rect: { x: 40, y: 12, width: 18, height: 14 },
};

/** A pack that serves every good from `SHEET`. */
const pack = { goodIconSource: () => SHEET } as unknown as PresentationPack;

const draws: unknown[][] = [];

describe('good icon pictures', () => {
  beforeEach(() => {
    // The canvas pictures are drawn on is made once and kept by its module.
    vi.resetModules();
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = () => Promise.resolve();
      },
    );
    const canvas = {
      width: 0,
      height: 0,
      toDataURL: () => 'data:crop',
      getContext: () => ({ canvas, drawImage: (...args: unknown[]) => draws.push(args.slice(1)) }),
    };
    vi.stubGlobal('document', { createElement: () => canvas });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the good's frame cut out of its sheet once, so a panel never makes the GPU upload the sheet", async () => {
    const { goodIconPicture } = await import('../../src/art/good-art.js');
    const cropped = {
      url: 'data:crop',
      sheet: { width: 18, height: 14 },
      rect: { x: 0, y: 0, width: 18, height: 14 },
    };
    expect(await goodIconPicture('wood', pack, null)).toEqual(cropped);
    expect(await goodIconPicture('wood', pack, null)).toEqual(cropped);
    expect(draws).toEqual([[40, 12, 18, 14, 0, 0, 18, 14]]);
  });

  it('draws from the sheet it could not cut, and reports it only from a page still there', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'Image',
        class {
          src = '';
          decode = () => Promise.reject(new DOMException('cannot be decoded', 'EncodingError'));
        },
      );
      const { diag } = await import('@open-northland/platform/log');
      const warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
      const { goodIconPicture } = await import('../../src/art/good-art.js');
      expect(await goodIconPicture('wood', pack, null)).toEqual(SHEET);
      expect(warn).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
