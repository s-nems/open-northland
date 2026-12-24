import { vi } from 'vitest';
import * as drawable from '../../src/gpu/textures/drawable-resource.js';

const RGBA = 4;

/** Stand canvases in for a headless run: every page reads back as one opaque `colour`. `restoreAllMocks` and
 *  `unstubAllGlobals` take them away. */
export function useOpaquePages(colour: readonly [number, number, number] = [140, 100, 60]): void {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  vi.spyOn(drawable, 'isDrawableResource').mockReturnValue(true);
  vi.spyOn(drawable, 'readable2dContext').mockImplementation(
    (width, height) =>
      ({
        canvas: { width, height },
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        putImageData: vi.fn(),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * RGBA) }),
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * RGBA);
          for (let at = 0; at < data.length; at += RGBA) data.set([...colour, 255], at);
          return { data };
        },
      }) as unknown as CanvasRenderingContext2D,
  );
}
