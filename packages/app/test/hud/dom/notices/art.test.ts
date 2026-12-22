import { afterEach, describe, expect, it, vi } from 'vitest';

const TINT = 0x2060c0;

describe('notice art painting', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('@open-northland/ui/ui-foundation');
  });

  it('reads back and recolours a glyph once per tint, then shows the kept picture', async () => {
    vi.resetModules();
    vi.doMock('@open-northland/ui/ui-foundation', () => ({
      uiFoundationArt: () => ({
        manifest: { notices: { names: ['skull', 'sword'], columns: 2, cell: 2 } },
        noticesUrl: 'notices.png',
      }),
    }));
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = (): Promise<void> => Promise.resolve();
      },
    );
    const reads = vi.fn(() => ({ data: new Uint8ClampedArray([255, 0, 255, 255]) }));
    let drawn = 0;
    const scratch = {
      width: 0,
      height: 0,
      toDataURL: () => `data:${drawn}`,
      getContext: () => ({
        canvas: scratch,
        drawImage: () => {
          drawn++;
        },
        getImageData: reads,
        putImageData: () => undefined,
      }),
    };
    vi.stubGlobal('document', { createElement: () => scratch });
    const { createNoticeArt } = await import('../../../../src/hud/dom/notices/art.js');
    const art = createNoticeArt();
    const images = [TINT, TINT, 0x00ff00].map((tint) => {
      const attributes = new Map<string, string>();
      const image = {
        getAttribute: (name: string) => attributes.get(name) ?? null,
        setAttribute: (name: string, value: string) => attributes.set(name, value),
      } as unknown as HTMLImageElement;
      art?.paint(image, 'skull', tint, () => undefined);
      return attributes;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(reads).toHaveBeenCalledTimes(2);
    expect(images[0]?.get('src')).toBe('data:1');
    expect(images[1]?.get('src')).toBe('data:1');
    expect(images[2]?.get('src')).toBe('data:2');
    expect(images[0]?.get('width')).toBe('2');
  });
});
