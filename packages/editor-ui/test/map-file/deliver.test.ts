// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import { deliverMapFile, fittedFileName, mapFileName } from '../../src/map-file/deliver.js';

let words: EditorMessages['mapFile'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).mapFile;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const ZIP = new Uint8Array([0x50, 0x4b, 0x05, 0x06]);

describe('a file name cut to what a file system takes', () => {
  it('keeps the ending and cuts the stem, by bytes', () => {
    const MOST_BYTES = 255;
    const named = (stem: string): string => `${stem}.fragment`;
    expect(fittedFileName('Wyspa', 'Fragment', named)).toBe('Wyspa.fragment');
    expect(fittedFileName('???', 'Fragment', named)).toBe('Fragment.fragment');
    for (const long of ['a'.repeat(300), 'ж'.repeat(200)]) {
      const fitted = fittedFileName(long, 'Fragment', named);
      expect(fitted.endsWith('.fragment')).toBe(true);
      expect(new TextEncoder().encode(fitted).length).toBeLessThanOrEqual(MOST_BYTES);
    }
  });
});

describe('the name a map’s file is offered under', () => {
  it('is the map’s name without what no file system takes, a draft marked as the game lists it', () => {
    expect(mapFileName('Dolina', false, words)).toBe('Dolina.zip');
    expect(mapFileName('Dolina', true, words)).toBe('Dolina (wersja robocza).zip');
    expect(mapFileName('a/b:c*d?"e"<f>|g\\h', false, words)).toBe('a b c d e f g h.zip');
    expect(mapFileName('..Wyspa\u0007 Ognia\u0085. ', false, words)).toBe('Wyspa Ognia.zip');
    expect(mapFileName(null, false, words)).toBe('Mapa.zip');
    expect(mapFileName('???', true, words)).toBe('Mapa (wersja robocza).zip');
    // Windows refuses a device's name as the part before the first dot, whatever follows it.
    expect(mapFileName('CON', false, words)).toBe('CON_.zip');
    expect(mapFileName('lpt1', false, words)).toBe('lpt1_.zip');
    expect(mapFileName('Con.Wyspa', false, words)).toBe('Con_.Wyspa.zip');
    expect(mapFileName('aux .mapa', true, words)).toBe('aux_ .mapa (wersja robocza).zip');
    expect(mapFileName('COM0', false, words)).toBe('COM0_.zip');
    expect(mapFileName('LPT²', false, words)).toBe('LPT²_.zip');
    expect(mapFileName('Console', false, words)).toBe('Console.zip');
    expect(mapFileName('COM10', false, words)).toBe('COM10.zip');
    // A name is bounded by the bytes a file system counts: two a Cyrillic letter, three a Chinese one.
    const cyrillic = mapFileName('ж'.repeat(300), true, words);
    expect(new TextEncoder().encode(cyrillic).length).toBeLessThanOrEqual(255);
    expect(cyrillic).toMatch(/^ж+ \(wersja robocza\)\.zip$/);
    expect(new TextEncoder().encode(mapFileName('龍'.repeat(300), false, words)).length).toBeLessThanOrEqual(
      255,
    );
  });
});

describe('a map’s file handed to the author', () => {
  it('downloads in a browser under its name, and the keyboard stays where it was', async () => {
    const held = document.body.appendChild(document.createElement('button'));
    held.focus();
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:map', revokeObjectURL: () => undefined });
    const clicked: { download: string; href: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href });
    });
    expect(await deliverMapFile(ZIP, 'Dolina.zip')).toEqual({ kind: 'saved', name: 'Dolina.zip' });
    expect(clicked).toEqual([{ download: 'Dolina.zip', href: 'blob:map' }]);
    expect(document.activeElement).toBe(held);
    expect(document.querySelector('a')).toBeNull();
  });

  it('asks the shell’s dialog on desktop and says how it ended', async () => {
    const asked: string[] = [];
    let answer: { kind: string; name?: string; message?: string } = {
      kind: 'saved',
      name: 'Gdzie indziej.zip',
    };
    vi.stubGlobal('desktop', {
      maps: {
        saveFile: async (name: string) => {
          asked.push(name);
          return answer;
        },
      },
    });
    expect(await deliverMapFile(ZIP, 'Dolina.zip')).toEqual({ kind: 'saved', name: 'Gdzie indziej.zip' });
    answer = { kind: 'cancelled' };
    expect(await deliverMapFile(ZIP, 'Dolina.zip')).toEqual({ kind: 'cancelled' });
    answer = { kind: 'failed', message: 'disk' };
    expect(await deliverMapFile(ZIP, 'Dolina.zip')).toEqual({ kind: 'failed' });
    expect(asked).toEqual(['Dolina.zip', 'Dolina.zip', 'Dolina.zip']);
  });
});
