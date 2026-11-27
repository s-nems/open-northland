// @vitest-environment jsdom
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ImportOutcome } from '../../../../src/entries/editor/library/client.js';
import type { ImportedMap } from '../../../../src/entries/editor/library/protocol.js';
import { createMapFileLoad } from '../../../../src/entries/editor/map-file/load.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { PACK, SAVED } from '../save/support.js';

let words: EditorMessages['mapFile'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).mapFile;
});
afterEach(() => document.body.replaceChildren());

const COPY = { id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', made: SAVED, pack: PACK };
const MAP: ImportedMap = { mapId: COPY.id, title: { pol: 'Dolina' }, renamed: false, refused: null };

/** „Wczytaj z pliku” over a worker that answers `outcome`; what it was asked and what it said. */
function mounted(outcome: ImportOutcome, copyStamp: typeof COPY | null = COPY) {
  const asked: Blob[] = [];
  const loaded: ImportedMap[] = [];
  const load = createMapFileLoad({
    words,
    importZip: async (file) => {
      asked.push(file);
      return outcome;
    },
    copyStamp: () => copyStamp,
    takenTitles: async () => [],
    tag: 'pl',
    loaded: (map) => loaded.push(map),
  });
  document.body.append(load.button, load.status);
  /** Picks `file` in the browser's picker, as the author does after the click. */
  const pick = (file: File): void => {
    load.button.click();
    const input = load.status.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('no picker');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  const said = (): string => load.status.querySelector('p')?.textContent ?? '';
  return { load, pick, said, asked, loaded };
}

describe('„Wczytaj z pliku”', () => {
  it('reads the picked file in the worker and hands on the map the library took', async () => {
    const { pick, asked, loaded, said, load } = mounted({ imported: true, map: MAP });
    expect(load.button.textContent).toBe('Wczytaj z pliku');
    const file = new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip');
    pick(file);
    await vi.waitFor(() => expect(loaded).toEqual([MAP]));
    expect(asked).toEqual([file]);
    expect(said()).toBe('');
  });

  it('says beside the button why the library took no map, and takes the next file', async () => {
    const { pick, said, load } = mounted({ imported: false, failure: { kind: 'zip', refusal: 'noMap' } });
    load.button.focus();
    pick(new File([new Uint8Array([1])], 'zdjęcie.png'));
    await vi.waitFor(() =>
      expect(said()).toBe('Nie wczytano pliku „zdjęcie.png”. W tym pliku nie ma mapy zapisanej w edytorze.'),
    );
    expect(load.button.getAttribute('aria-disabled')).not.toBe('true');
    expect(document.activeElement).toBe(load.button);
  });

  it('refuses a file larger than a map’s zip before anything reads it', async () => {
    const { pick, said, asked } = mounted({ imported: true, map: MAP });
    const file = new File([new Uint8Array(1)], 'wielka.zip');
    Object.defineProperty(file, 'size', { value: MAX_MAP_ZIP_BYTES + 1 });
    pick(file);
    await vi.waitFor(() => expect(said()).toMatch(/^Nie wczytano pliku „wielka\.zip”\. Plik jest większy/));
    expect(asked).toEqual([]);
  });

  it('asks the shell’s dialog on desktop for a file no larger than a map’s zip, which it refuses unread', async () => {
    const asked: unknown[][] = [];
    vi.stubGlobal('desktop', {
      maps: {
        pick: async (...args: unknown[]) => {
          asked.push(args);
          return { kind: 'failed', failure: 'too-large', message: 'File exceeds limit' };
        },
        cancelPick: async () => undefined,
      },
    });
    const { load, said } = mounted({ imported: true, map: MAP });
    load.button.click();
    await vi.waitFor(() => expect(said()).toMatch(/^Plik jest większy niż największa mapa/));
    expect(asked).toEqual([['archive', MAX_MAP_ZIP_BYTES]]);
    vi.unstubAllGlobals();
  });

  it('says a build that knows no data pack reads no map from a file', async () => {
    const { pick, said, asked } = mounted({ imported: true, map: MAP }, null);
    pick(new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip'));
    await vi.waitFor(() => expect(said()).toContain('nie zna swojej paczki danych'));
    expect(asked).toEqual([]);
  });
});
