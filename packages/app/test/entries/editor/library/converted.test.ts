import { MAP_DOCUMENT_SUFFIXES, MetaDocument } from '@open-northland/data/map-format';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONVERSION_VIEW, plaintextMap } from '../../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../../map-import/test/support/opus.js';
import { prepareLocalImport } from '../../../../src/content/local-import/convert.js';
import type { LocalMapInput } from '../../../../src/content/local-import/input.js';
import type { ConvertedFiles } from '../../../../src/entries/editor/library/protocol.js';
import { PACK, SAVED, watchedStorage } from '../save/support.js';
import { contents, libraryClientOver } from './support.js';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => vi.unstubAllGlobals());

const FIRST = { id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', made: SAVED, pack: PACK };
const SECOND = { id: '2a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', made: SAVED, pack: PACK };

/** The synthetic original map as the folder an author picks. */
function folder(): LocalMapInput {
  return {
    kind: 'folder',
    name: 'Dolina',
    files: Object.entries(plaintextMap('Dolina')).map(([path, data]) => ({
      path,
      file: new Blob([typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)]),
    })),
  };
}

/** The one map the game's local import makes of `input`. */
async function converted(input: LocalMapInput): Promise<ConvertedFiles> {
  const prepared = await prepareLocalImport(input, { view: CONVERSION_VIEW, opus: testOpus, installedAt: 1 });
  const [map] = prepared.maps;
  const [report] = prepared.scriptReports;
  if (map === undefined || report === undefined) throw new Error('the folder converted to no map');
  return { mapId: map.record.mapId, files: map.files, report };
}

describe('a converted original stored in the library', () => {
  it('comes in as a new editor map of the converted documents, and a second load as a second map', async () => {
    const watched = watchedStorage();
    const client = libraryClientOver(watched.open, CONVERSION_VIEW.joins);
    const first = await converted(folder());
    const sent = new Map([...first.files].map(([suffix, bytes]) => [suffix, bytes.slice()]));
    const outcome = await client.importConverted(first, FIRST, []);
    expect(outcome).toMatchObject({
      imported: true,
      map: { mapId: FIRST.id, title: { pol: 'Dolina' }, renamed: false },
      notes: { lost: [], changed: [] },
    });
    const stored = await watched.storage.readMap(FIRST.id);
    const meta = MetaDocument.parse(
      JSON.parse(new TextDecoder().decode(stored.files.get(MAP_DOCUMENT_SUFFIXES.meta))),
    );
    // No store holds the converted original, so the copy names none.
    expect(meta.origin).toEqual({ kind: 'editor' });
    const records = await watched.open().store.list();
    expect(records.map((record) => [record.mapId, record.source])).toEqual([[FIRST.id, 'editor']]);
    // Beside who the map is, the copy holds what the conversion wrote but the stamps a copy takes.
    const { [MAP_DOCUMENT_SUFFIXES.meta]: storedMeta, ...storedRest } = Object.fromEntries(
      contents(stored.files),
    );
    const { [MAP_DOCUMENT_SUFFIXES.meta]: sentMeta, ...sentRest } = Object.fromEntries(contents(sent));
    expect(storedRest).toEqual(sentRest);
    expect(storedMeta).toMatchObject({ title: (sentMeta as MetaDocument).title });

    const again = await client.importConverted(await converted(folder()), SECOND, [meta.title]);
    expect(again).toMatchObject({ imported: true, map: { mapId: SECOND.id, renamed: true } });
    expect((await watched.open().store.list()).map((record) => record.mapId).sort()).toEqual([
      FIRST.id,
      SECOND.id,
    ]);
  });

  it('refuses a map whose document is no text, and stores nothing', async () => {
    const watched = watchedStorage();
    const client = libraryClientOver(watched.open, CONVERSION_VIEW.joins);
    const map = await converted(folder());
    const files = new Map(map.files);
    files.set(MAP_DOCUMENT_SUFFIXES.strings, Uint8Array.of(0xff, 0xfe, 0xfd));
    expect(await client.importConverted({ ...map, files }, FIRST, [])).toEqual({
      imported: false,
      failure: { kind: 'zip', refusal: 'damaged' },
    });
    expect(await watched.open().store.list()).toEqual([]);
  });
});
