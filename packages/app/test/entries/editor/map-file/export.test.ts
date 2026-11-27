import { beforeAll, describe, expect, it } from 'vitest';
import type { Delivered } from '../../../../src/entries/editor/map-file/deliver.js';
import {
  createOpenMapExport,
  type OpenMapExportDeps,
} from '../../../../src/entries/editor/map-file/export.js';
import type { MissingFile } from '../../../../src/entries/editor/map-file/refusal.js';
import type { SaveFailure } from '../../../../src/entries/editor/save/protocol.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
const LANGUAGE_NAMES = {
  pol: 'polski',
  eng: 'angielski',
  ger: 'niemiecki',
  rus: 'rosyjski',
  ita: 'włoski',
  chs: 'chiński',
  cht: 'chiński tradycyjny',
} as const;

const ZIP = new Uint8Array([0x50, 0x4b]);

/** The open map's export over a saver that is `stored` and `unsaved` as given, whose save stores
 *  every change unless `refuses`; what it saved, zipped and handed over, and what it said. */
function opened(state: {
  stored: boolean;
  unsaved: boolean;
  refuses?: SaveFailure;
  delivered?: Delivered;
  zip?: null;
  missing?: MissingFile;
}) {
  const done = { saves: 0, zips: 0, delivered: [] as string[], toasts: [] as string[] };
  const saver: OpenMapExportDeps['saver'] = {
    get stored() {
      return state.stored;
    },
    get unsaved() {
      return state.unsaved;
    },
    failure: null,
    async save() {
      done.saves += 1;
      if (state.refuses !== undefined) return { saved: false, failure: state.refuses };
      state.unsaved = false;
      return { saved: true, mapId: 'map', title: { pol: 'Dolina' } };
    },
    async exportZip() {
      done.zips += 1;
      if (state.missing !== undefined) return { kind: 'missing', file: state.missing };
      return state.zip === null ? { kind: 'failed' } : { kind: 'zip', zip: ZIP };
    },
  };
  const exporter = createOpenMapExport({
    editorWords: words,
    languageNames: LANGUAGE_NAMES,
    saver,
    name: () => 'Dolina',
    draft: async () => false,
    deliver: async (_zip, name) => {
      done.delivered.push(name);
      return state.delivered ?? { kind: 'saved', name };
    },
  });
  const toast = (text: string): void => {
    done.toasts.push(text);
  };
  return { exporter, done, toast };
}

describe('„Zapisz do pliku” of the open map', () => {
  it('saves what is unsaved first, so the file holds the map as the library does', async () => {
    const { exporter, done, toast } = opened({ stored: true, unsaved: true });
    await exporter.saved(toast);
    expect(done).toEqual({
      saves: 1,
      zips: 1,
      delivered: ['Dolina.zip'],
      toasts: ['Zapisano plik „Dolina.zip”.'],
    });
  });

  it('writes the map as it is open when the store refuses its save, and says the library keeps the last save', async () => {
    const { exporter, done, toast } = opened({
      stored: true,
      unsaved: true,
      refuses: { kind: 'full', where: 'browser', needs: 1 },
    });
    await exporter.saved(toast);
    expect(done.saves).toBe(1);
    expect(done.toasts).toEqual([
      'Zapisano plik „Dolina.zip” z mapą taką, jak jest teraz otwarta. „Moje mapy” mają nadal ostatni zapis.',
    ]);
  });

  it('never saves a copy the library holds nothing of, and says the file holds it alone', async () => {
    const { exporter, done, toast } = opened({ stored: false, unsaved: true });
    await exporter.saved(toast);
    expect(done.saves).toBe(0);
    expect(done.toasts).toEqual(['Zapisano plik „Dolina.zip”. Tej kopii nie ma jeszcze w „Moich mapach”.']);
  });

  it('writes the map as it is open without a save, the way out of a refused one', async () => {
    const { exporter, done, toast } = opened({ stored: true, unsaved: true });
    await exporter.asOpen(toast);
    expect(done.saves).toBe(0);
    expect(done.toasts[0]).toContain('z mapą taką, jak jest teraz otwarta');
  });

  it('says it failed when no zip or no file came of it, and nothing when the author closed the dialog', async () => {
    const failed = opened({ stored: true, unsaved: false, zip: null });
    await failed.exporter.saved(failed.toast);
    expect(failed.done.toasts).toEqual(['Nie udało się zapisać pliku z mapą.']);
    const refused = opened({ stored: true, unsaved: false, delivered: { kind: 'failed' } });
    await refused.exporter.saved(refused.toast);
    expect(refused.done.toasts).toEqual(['Nie udało się zapisać pliku z mapą.']);
    const closed = opened({ stored: true, unsaved: false, delivered: { kind: 'cancelled' } });
    await closed.exporter.saved(closed.toast);
    expect(closed.done.toasts).toEqual([]);
  });

  it('writes no file of a map that lists a picture or recording it lacks, and says which and where to put it back', async () => {
    const page = { kind: 'page', subMap: null, page: 'pg1', label: 'Strona 1', at: 1, of: 1 } as const;
    const recording = opened({
      stored: true,
      unsaved: false,
      missing: { type: 'audio/ogg', use: { ...page, language: 'pol' } },
    });
    await recording.exporter.saved(recording.toast);
    expect(recording.done.delivered).toEqual([]);
    expect(recording.done.toasts).toEqual([
      'Nie zapisano pliku: brakuje nagrania (polski) ze strony odprawy „Strona 1”. Wstaw go ponownie albo usuń w „Teksty i pliki”, na karcie „Pliki”.',
    ]);
    const picture = opened({
      stored: true,
      unsaved: false,
      missing: { type: 'image/png', use: { kind: 'mapPicture' } },
    });
    await picture.exporter.asOpen(picture.toast);
    expect(picture.done.toasts[0]).toMatch(/^Nie zapisano pliku: brakuje obrazu mapy\./);
  });

  it('writes one file for presses that come while one is written', async () => {
    const { exporter, done, toast } = opened({ stored: true, unsaved: false });
    const first = exporter.saved(toast);
    expect(exporter.running).toBe(true);
    await Promise.all([first, exporter.asOpen(toast)]);
    expect([done.zips, exporter.running]).toEqual([1, false]);
  });
});
