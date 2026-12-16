// @vitest-environment jsdom
import { readMapZip } from '@open-northland/map-import/map-zip';
import { zipSync } from 'fflate';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONVERSION_VIEW, mapDat, plaintextMap, under } from '../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../map-import/test/support/opus.js';
import { LocalImportError } from '../../../src/content/local-import/client.js';
import { prepareLocalImport } from '../../../src/content/local-import/convert.js';
import type { ConvertedOutcome, ImportOutcome } from '../../../src/editor/library/client.js';
import type {
  ConvertedFiles,
  HeldMap,
  ImportedMap,
  ImportWay,
} from '../../../src/editor/library/protocol.js';
import { takeConvertedNote } from '../../../src/editor/map-file/converted-note.js';
import { createMapFileLoad, type MapFileLoadDeps } from '../../../src/editor/map-file/load.js';
import type { OriginalLoadDeps } from '../../../src/editor/map-file/original.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { messages } from '../../../src/i18n/index.js';
import { PACK, SAVED } from '../save/support.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const COPY = { id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', made: SAVED, pack: PACK };
const MAP: ImportedMap = {
  mapId: COPY.id,
  title: { pol: 'Dolina' },
  renamed: false,
  replaced: false,
  refused: null,
  players: [],
};
const NOTES = {
  lost: [{ kind: 'skippedUnits' as const, count: 2 }],
  resolved: [],
  changed: [],
};
/** Where a map.dat cut short ends: inside its chunks, so it does not decode. */
const CUT_MAP_DAT_BYTES = 40;
const game = () => messages().mapCatalogue.localImport;

/** The game's local import of `input`, in this thread. */
const realConvert: OriginalLoadDeps['convert'] = (input, options) =>
  prepareLocalImport(input, { view: CONVERSION_VIEW, opus: testOpus, installedAt: 1, ...options });

/** The controls over a library worker that takes every converted map and answers `zip` for a zip,
 *  or what `zip` gives for the way it is read. */
function mounted(
  overrides: Partial<MapFileLoadDeps> = {},
  zip: ImportOutcome | ((way: ImportWay) => ImportOutcome) = { kind: 'imported', map: MAP },
) {
  const zips: Blob[] = [];
  const ways: ImportWay[] = [];
  const stored: ConvertedFiles[] = [];
  const opened: string[] = [];
  const shown: (readonly string[])[] = [];
  let next = 0;
  const load = createMapFileLoad({
    words,
    worker: {
      importZip: async (file, way) => {
        zips.push(file);
        ways.push(way);
        return typeof zip === 'function' ? zip(way) : zip;
      },
      importConverted: async (converted): Promise<ConvertedOutcome> => {
        stored.push(converted);
        const mapId = `${COPY.id.slice(0, -1)}${next++}`;
        return { imported: true, map: { ...MAP, mapId }, notes: NOTES };
      },
    },
    copyStamp: () => COPY,
    takenTitles: async () => [],
    tag: 'pl',
    language: 'pol',
    scale: () => 1,
    loaded: (map) => opened.push(`zip:${map.mapId}`),
    openMapId: () => null,
    saveOpenMap: async () => true,
    reopen: (mapId) => opened.push(`reopened:${mapId}`),
    openHeld: (mapId) => opened.push(`held:${mapId}`),
    converted: (map) => opened.push(`converted:${map.mapId}`),
    convertedSeveral: async (mapIds) => {
      shown.push(mapIds);
    },
    convert: realConvert,
    ...overrides,
  });
  document.body.append(load.fileButton, load.folderButton, load.status);
  const pickers = load.status.querySelectorAll<HTMLInputElement>('input[type="file"]');
  /** Gives `files` to the picker the button opens, as the author does after the click. */
  const pick = (folder: boolean, files: File[]): void => {
    (folder ? load.folderButton : load.fileButton).click();
    const input = pickers[folder ? 1 : 0];
    if (input === undefined) throw new Error('no picker');
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  const said = (): string => load.status.querySelector('p')?.textContent ?? '';
  return { load, pick, said, zips, ways, stored, opened, shown };
}

const encoded = (data: string | Uint8Array): Uint8Array<ArrayBuffer> =>
  typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
/** The files of a folder named `name` as the browser's folder picker gives them. */
function folderFiles(name: string, files: Record<string, string | Uint8Array>): File[] {
  return Object.entries(files).map(([path, data]) => {
    const picked = new File([encoded(data)], path.split('/').at(-1) ?? path);
    Object.defineProperty(picked, 'webkitRelativePath', { value: `${name}/${path}` });
    return picked;
  });
}

describe('loading a map from disk', () => {
  it('reads a file with no original-format map as an editor’s zip', async () => {
    const { pick, zips, opened, said } = mounted({
      convert: async () => {
        throw new LocalImportError('no-map', 'no folder holds a map.dat');
      },
    });
    const file = new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip');
    pick(false, [file]);
    await vi.waitFor(() => expect(opened).toEqual([`zip:${MAP.mapId}`]));
    expect(zips).toEqual([file]);
    expect(said()).toBe(game().hint);
  });

  it('reads a folder with a map’s own files as the editor’s zip of that map', async () => {
    const { pick, zips, opened } = mounted();
    const files = { [`${COPY.id}.meta.json`]: '{"a":1}', [`${COPY.id}.texts.json`]: '{"b":2}' };
    pick(true, folderFiles('Dolina', files));
    await vi.waitFor(() => expect(opened).toEqual([`zip:${MAP.mapId}`]));
    const read = await readMapZip(new Uint8Array((await zips[0]?.arrayBuffer()) ?? []));
    expect(read.ok && [read.mapId, read.texts.get('.meta.json'), read.texts.get('.texts.json')]).toEqual([
      COPY.id,
      '{"a":1}',
      '{"b":2}',
    ]);
  });

  it('asks for one map of a folder of several before it reads any of them', async () => {
    const { pick, zips, said } = mounted();
    const files = folderFiles('Moje mapy', {
      [`A/${COPY.id}.meta.json`]: '{}',
      [`B/${COPY.id.slice(0, -1)}1.meta.json`]: '{}',
    });
    const reads = files.map((each) => vi.spyOn(each, 'arrayBuffer'));
    pick(true, files);
    await vi.waitFor(() =>
      expect(said()).toBe(`Nie wczytano folderu „Moje mapy”. ${words.mapFile.refusal.severalInFolder}`),
    );
    expect(zips).toEqual([]);
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it('converts a folder in the original format and hands on the one map, its notes kept for the editor', async () => {
    const { pick, opened, stored } = mounted();
    pick(true, folderFiles('Dolina', plaintextMap('Dolina')));
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(stored).toHaveLength(1);
    const [mapId] = opened.map((each) => each.replace('converted:', ''));
    expect(takeConvertedNote(mapId ?? '')).toMatchObject({ notes: NOTES, lone: false });
    expect(takeConvertedNote(mapId ?? '')).toBeNull();
  });

  it('says beside the buttons why nothing came in, in the game’s words or what to pick instead', async () => {
    const cases: [string, () => void | Promise<void>, string][] = [];
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'zdjecie.png');
    const { pick, said, load } = mounted({}, { kind: 'refused', failure: { kind: 'zip', refusal: 'noMap' } });
    cases.push([
      'a picture',
      () => pick(false, [png]),
      `Nie wczytano pliku „zdjecie.png”. ${game().unsupported}`,
    ]);
    cases.push([
      'a zip with no map',
      () => pick(false, [new File([new Uint8Array(zipSync({ 'czytaj.txt': encoded('nic') }))], 'nic.zip')]),
      `Nie wczytano pliku „nic.zip”. ${words.mapFile.refusal.noOriginalMap}`,
    ]);
    cases.push([
      'a folder without map.dat',
      () => pick(true, folderFiles('Pusty', { 'text/pol/strings.ini': '[text]\nstring "X"\n' })),
      `Nie wczytano folderu „Pusty”. ${words.mapFile.refusal.noMapInFolder}`,
    ]);
    cases.push([
      'a lone map.dat cut short',
      () => pick(false, [new File([mapDat().slice(0, CUT_MAP_DAT_BYTES)], 'map.dat')]),
      `Nie wczytano pliku „map.dat”. ${words.mapFile.refusal.brokenMapDat}`,
    ]);
    cases.push(['an empty folder', () => pick(true, []), words.mapFile.refusal.emptyFolder]);
    for (const [what, act, sentence] of cases) {
      load.fileButton.focus();
      await act();
      await vi.waitFor(() => expect([what, said()]).toEqual([what, sentence]));
      expect(load.status.querySelector('p')?.classList.contains('is-refused')).toBe(true);
      expect(document.activeElement).toBe(load.fileButton);
    }
  });

  it('lists several maps with a checkbox each and stores only those still ticked', async () => {
    const { pick, stored, shown } = mounted();
    const pack = { ...under('A', plaintextMap('Pierwsza')), ...under('B', plaintextMap('Druga')) };
    pick(true, folderFiles('Paczka', pack));
    const dialog = await vi.waitFor(() => {
      const found = document.querySelector('dialog');
      if (found === null) throw new Error('no dialog yet');
      return found;
    });
    expect(dialog.getAttribute('aria-label')).toBe('Które mapy wczytać?');
    const boxes = [...dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((box) => box.checked)).toEqual([true, true]);
    const primary = dialog.querySelector<HTMLButtonElement>('.on-button--primary');
    for (const box of boxes) {
      box.checked = false;
      box.dispatchEvent(new Event('change'));
    }
    expect(primary?.disabled).toBe(true);
    const [first] = boxes;
    if (first === undefined || primary === null) throw new Error('no choice');
    first.checked = true;
    first.dispatchEvent(new Event('change'));
    primary.click();
    await vi.waitFor(() => expect(shown).toHaveLength(1));
    expect(stored).toHaveLength(1);
    const summary = document.querySelector('dialog');
    expect(summary?.getAttribute('aria-label')).toBe('Wczytano 1 z 1 mapy');
    expect(summary?.textContent).toContain('Nie przeniesiono: 1, zmieniono: 0.');
    expect(summary?.textContent).toContain('„Moich mapach”');
  });

  it('lists a map folder whose map.dat is cut short as refused, stores the others and counts it in the summary', async () => {
    const { pick, stored, shown } = mounted();
    const cut = { ...plaintextMap('Trzecia'), 'map.dat': mapDat().slice(0, CUT_MAP_DAT_BYTES) };
    const pack = {
      ...under('A', plaintextMap('Pierwsza')),
      ...under('B', plaintextMap('Druga')),
      ...under('C', cut),
    };
    pick(true, folderFiles('Paczka', pack));
    const dialog = await vi.waitFor(() => {
      const found = document.querySelector('dialog');
      if (found === null) throw new Error('no dialog yet');
      return found;
    });
    const boxes = [...dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((box) => box.checked)).toEqual([true, true]);
    const refused = [...dialog.querySelectorAll('.editor-mapfile__choice--refused')];
    expect(refused).toHaveLength(1);
    expect(refused[0]?.querySelector('input')).toBeNull();
    dialog.querySelector<HTMLButtonElement>('.on-button--primary')?.click();
    await vi.waitFor(() => expect(shown).toHaveLength(1));
    expect([stored.length, shown[0]?.length]).toEqual([2, 2]);
    const summary = document.querySelector('dialog');
    expect(summary?.getAttribute('aria-label')).toBe('Wczytano 2 z 3 map');
    expect(summary?.querySelectorAll('.editor-mapfile__choice--refused')).toHaveLength(1);
  });

  it('names a draft’s player in the summary as the editor names it', async () => {
    const seat = {
      player: 0,
      type: 'human' as const,
      tribeId: 1,
      colorId: 0,
      claimable: true,
      hidden: false,
      aiAllowed: true,
      noneAllowed: false,
      hasComputerControl: false,
    };
    const draft: ImportedMap = {
      ...MAP,
      refused: {
        stage: 'playable',
        refusals: [{ reason: 'playable.personSeatWithoutUnit', params: { seat: 0 } }],
        omitted: 0,
      },
      players: [seat],
    };
    const { pick } = mounted({
      worker: {
        importZip: async () => ({ kind: 'imported', map: MAP }),
        importConverted: async () => ({ imported: true, map: draft, notes: NOTES }),
      },
    });
    pick(true, folderFiles('Paczka', { ...under('A', plaintextMap('A')), ...under('B', plaintextMap('B')) }));
    const choice = await vi.waitFor(() => {
      const found = document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
      if (found === null) throw new Error('no choice yet');
      return found;
    });
    choice.click();
    await vi.waitFor(() =>
      expect(document.querySelector('dialog')?.textContent).toContain(
        'Wersja robocza: Gracz 0 (niebieski) nie ma żadnej jednostki.',
      ),
    );
  });

  it('stops at „Anuluj” and leaves the library as it was', async () => {
    const { pick, said, stored, load } = mounted({
      convert: (_input, options) =>
        new Promise((_resolve, reject) => {
          const stop = () => reject(new DOMException('stop', 'AbortError'));
          if (options.signal?.aborted) stop();
          options.signal?.addEventListener('abort', stop);
        }),
    });
    pick(true, folderFiles('Dolina', plaintextMap('Dolina')));
    const cancel = load.status.querySelector<HTMLButtonElement>('.editor-library__cancel');
    await vi.waitFor(() => expect(cancel?.hidden).toBe(false));
    cancel?.click();
    await vi.waitFor(() =>
      expect(said()).toBe('Przerwano wczytywanie „Dolina”. W „Moich mapach” nic się nie zmieniło.'),
    );
    expect(stored).toEqual([]);
    expect(document.activeElement).toBe(load.fileButton);
  });

  it('reads no editor’s zip once „Anuluj” stopped it, and holds „Anuluj” while the library reads one', async () => {
    const noOriginal = async (): Promise<never> => {
      throw new LocalImportError('no-map', 'no folder holds a map.dat');
    };
    let titlesAsked = (): void => undefined;
    let giveTitles = (): void => undefined;
    const early = mounted({
      convert: noOriginal,
      takenTitles: () =>
        new Promise((resolve) => {
          giveTitles = () => resolve([]);
          titlesAsked();
        }),
    });
    const asked = new Promise<void>((resolve) => {
      titlesAsked = resolve;
    });
    early.pick(false, [new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip')]);
    await asked;
    early.load.status.querySelector<HTMLButtonElement>('.editor-library__cancel')?.click();
    giveTitles();
    await vi.waitFor(() =>
      expect(early.said()).toBe('Przerwano wczytywanie „dolina.zip”. W „Moich mapach” nic się nie zmieniło.'),
    );
    expect([early.zips, early.opened]).toEqual([[], []]);
    early.load.dispose();
    document.body.replaceChildren();

    let reading = (): void => undefined;
    let read = (): void => undefined;
    const reads = new Promise<void>((resolve) => {
      reading = resolve;
    });
    const late = mounted({
      convert: noOriginal,
      worker: {
        importZip: () =>
          new Promise((resolve) => {
            read = () => resolve({ kind: 'imported', map: MAP });
            reading();
          }),
        importConverted: async () => ({ imported: false, failure: { kind: 'failed', message: 'none' } }),
      },
    });
    late.pick(false, [new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip')]);
    await reads;
    const cancel = late.load.status.querySelector<HTMLButtonElement>('.editor-library__cancel');
    expect(cancel?.getAttribute('aria-disabled')).toBe('true');
    cancel?.click();
    read();
    await vi.waitFor(() => expect(late.opened).toEqual([`zip:${MAP.mapId}`]));
  });

  it('says how much room the library lacks for a converted map', async () => {
    const { pick, said } = mounted({
      worker: {
        importZip: async () => ({ kind: 'imported', map: MAP }),
        importConverted: async () => ({
          imported: false,
          failure: { kind: 'full', where: 'browser', needs: 3 * 1024 * 1024 },
        }),
      },
    });
    pick(true, folderFiles('Dolina', plaintextMap('Dolina')));
    await vi.waitFor(() =>
      expect(said()).toBe('Nie wczytano folderu „Dolina”. Za mało miejsca na tę mapę (3 MiB).'),
    );
  });

  it('takes one file or folder dropped at a time', async () => {
    const { load, said } = mounted();
    const target = document.createElement('section');
    document.body.append(target);
    load.watchDrops(target);
    const files = [new File(['a'], 'a.zip'), new File(['b'], 'b.zip')];
    const transfer = {
      types: ['Files'],
      items: files.map((each) => ({ kind: 'file', getAsFile: () => each, webkitGetAsEntry: () => null })),
    };
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: transfer });
    target.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(said()).toBe(game().oneInput));
  });

  it('reads nothing in a build that stamps no copy', async () => {
    const { pick, said, stored } = mounted({ copyStamp: () => null });
    pick(true, folderFiles('Dolina', plaintextMap('Dolina')));
    await vi.waitFor(() => expect(said()).toContain('nie zna swojej paczki danych'));
    expect(stored).toEqual([]);
  });

  it('asks the shell’s dialog for a folder on desktop', async () => {
    const asked: unknown[][] = [];
    vi.stubGlobal('desktop', {
      maps: {
        pick: async (...args: unknown[]) => {
          asked.push(args);
          return { kind: 'cancelled' };
        },
        cancelPick: async () => undefined,
      },
    });
    const { load, said } = mounted();
    load.folderButton.click();
    await vi.waitFor(() => expect(asked).toEqual([['folder']]));
    await vi.waitFor(() => expect(said()).toBe(game().hint));
  });
});

/** The map held under the zip's id, at revision 3 of its own, the zip at `incoming`. */
function heldMap(verdict: HeldMap['comparison']['verdict'], more: Partial<HeldMap> = {}): HeldMap {
  const facts = { version: null, savedAt: SAVED.at, author: 'Ola' };
  return {
    mapId: MAP.mapId,
    title: { pol: 'Dolina' },
    revision: 'stored-revision',
    comparison: {
      verdict,
      rulesDiffer: false,
      incoming: { ...facts, revision: verdict === 'newer' ? 4 : verdict === 'older' ? 2 : 3 },
      held: { ...facts, revision: 3, version: { label: '4.0', changed: true } },
    },
    replaceable: true,
    binned: false,
    ...more,
  };
}

/** A worker that asks about `held` for a zip read keeping its own id, and stores any other read. */
const asking =
  (held: HeldMap) =>
  (way: ImportWay): ImportOutcome =>
    way.kind === 'own'
      ? { kind: 'held', held }
      : { kind: 'imported', map: { ...MAP, replaced: way.kind === 'replace' } };

const zipFile = () => new File([new Uint8Array([0x50, 0x4b])], 'dolina.zip');
const noOriginal = {
  convert: async (): Promise<never> => {
    throw new LocalImportError('no-map', 'no folder holds a map.dat');
  },
};

/** The question's dialog once it opened. */
const question = () =>
  vi.waitFor(() => {
    const found = document.querySelector('dialog');
    if (found === null) throw new Error('no question yet');
    return found;
  });
const buttons = (dialog: HTMLDialogElement) =>
  [...dialog.querySelectorAll<HTMLButtonElement>('button.on-button')].map((each) => each.textContent);

describe('a zip of a map the library holds', () => {
  it('asks with both sides, replace first for a newer file, and replaces over the revision asked at', async () => {
    const { pick, ways, opened } = mounted(
      noOriginal,
      asking(heldMap('newer', { comparison: { ...heldMap('newer').comparison, rulesDiffer: true } })),
    );
    pick(false, [zipFile()]);
    const dialog = await question();
    const own = words.mapFile.held;
    expect(dialog.textContent).toContain('W pliku jest nowsza wersja mapy „Dolina”.');
    expect(dialog.textContent).toContain('4.0 + zmiany · zapis nr 3');
    expect(dialog.textContent).toContain('autor: Ola');
    expect(dialog.textContent).toContain(own.savedGames);
    expect(buttons(dialog)).toEqual([own.cancel, own.keepBoth, own.replace]);
    dialog.querySelector<HTMLButtonElement>('.on-button--primary')?.click();
    await vi.waitFor(() => expect(opened).toEqual([`zip:${MAP.mapId}`]));
    expect(ways).toEqual([
      { kind: 'own', open: null },
      { kind: 'replace', over: 'stored-revision' },
    ]);
  });

  it('makes keeping both the default for an older file or another copy, and warns before a replace', async () => {
    for (const verdict of ['older', 'diverged'] as const) {
      const { pick, ways } = mounted(noOriginal, asking(heldMap(verdict)));
      pick(false, [zipFile()]);
      const dialog = await question();
      const own = words.mapFile.held;
      expect(buttons(dialog)).toEqual([own.cancel, own.replace, own.keepBoth]);
      expect(dialog.textContent).toContain(verdict === 'older' ? own.olderWarning : own.divergedWarning);
      expect(dialog.textContent).not.toContain(own.savedGames);
      dialog.querySelector<HTMLButtonElement>('.on-button--primary')?.click();
      await vi.waitFor(() => expect(ways).toEqual([{ kind: 'own', open: null }, { kind: 'copy' }]));
      document.body.replaceChildren();
    }
  });

  it('offers only to keep both beside a download, and stores nothing when cancelled', async () => {
    const { pick, ways, said } = mounted(noOriginal, asking(heldMap('newer', { replaceable: false })));
    pick(false, [zipFile()]);
    const dialog = await question();
    const own = words.mapFile.held;
    expect(buttons(dialog)).toEqual([own.cancel, own.keepBoth]);
    dialog.querySelector<HTMLButtonElement>('button.on-button')?.click();
    await vi.waitFor(() =>
      expect(said()).toBe('Przerwano wczytywanie „dolina.zip”. W „Moich mapach” nic się nie zmieniło.'),
    );
    expect(ways).toEqual([{ kind: 'own', open: null }]);
  });

  it('says an identical map is already here and opens it', async () => {
    const { pick, ways, opened } = mounted(noOriginal, asking(heldMap('identical')));
    pick(false, [zipFile()]);
    const dialog = await question();
    expect(dialog.textContent).toContain(words.mapFile.held.title);
    dialog.querySelector<HTMLButtonElement>('.on-button--primary')?.click();
    await vi.waitFor(() => expect(opened).toEqual([`held:${MAP.mapId}`]));
    expect(ways).toEqual([{ kind: 'own', open: null }]);
  });

  it('saves the open map before it asks, opens it again once replaced, and refuses when it cannot save', async () => {
    let saves = 0;
    const open = { openMapId: () => MAP.mapId, saveOpenMap: async () => ++saves > 0 };
    const { pick, ways, opened } = mounted({ ...noOriginal, ...open }, asking(heldMap('newer')));
    pick(false, [zipFile()]);
    const dialog = await question();
    expect(dialog.textContent).toContain(words.mapFile.held.open);
    dialog.querySelector<HTMLButtonElement>('.on-button--primary')?.click();
    await vi.waitFor(() => expect(opened).toEqual([`reopened:${MAP.mapId}`]));
    expect(saves).toBe(1);
    expect(ways.map((way) => way.kind)).toEqual(['own', 'own', 'replace']);
    document.body.replaceChildren();

    const unsaved = mounted(
      { ...noOriginal, openMapId: () => MAP.mapId, saveOpenMap: async () => false },
      asking(heldMap('newer')),
    );
    unsaved.pick(false, [zipFile()]);
    await vi.waitFor(() =>
      expect(unsaved.said()).toBe(`Nie wczytano pliku „dolina.zip”. ${words.mapFile.refusal.openNotSaved}`),
    );
    expect(document.querySelector('dialog')).toBeNull();
  });
});
