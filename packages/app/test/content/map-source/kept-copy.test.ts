import { keptCopySuffix, MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/data/map-format';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { describe, expect, it } from 'vitest';
import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
} from '../../../src/content/map-source/installed.js';
import { withKeptCopies } from '../../../src/content/map-source/kept-copy.js';

const MAP = '0b8f6a52-3c1d-4e7a-9f2b-6d5c4e3a2b1c';
const OLDER = MAP_FORMAT_VERSION - 1;
const COPY = keptCopySuffix(OLDER);
const DOCUMENTS: readonly MapFileSuffix[] = ['.terrain.json', '.meta.json', '.sub-s1.terrain.json'];
const ASSET: MapFileSuffix = '.asset-0123456789abcdef.png';
const bytes = (text: string) => new TextEncoder().encode(text);

function record(mapFormat: number, suffixes: readonly MapFileSuffix[]): InstalledMapRecord {
  const fingerprint = 'a'.repeat(64);
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'editor',
    revision: '00000000-0000-4000-8000-000000000001',
    mapId: MAP,
    entryId: MAP,
    fingerprint,
    irVersion: 1,
    mapFormat,
    languages: ['pol'],
    index: { id: MAP, fingerprint, minimap: false, provenance: { kind: 'user', folder: MAP } },
    installedAt: 1,
    size: 1,
    suffixes,
  };
}

const stored = new Map<MapFileSuffix, Uint8Array>([
  ...DOCUMENTS.map((suffix) => [suffix, bytes(`{"older":"${suffix}"}`)] as const),
  [ASSET, bytes('picture')],
]);
const storedFiles = async () => stored;
const written = (suffixes: readonly MapFileSuffix[]) =>
  new Map(suffixes.map((suffix) => [suffix, bytes('{}')]));

describe('the copy a store keeps of older documents', () => {
  it('is made by the write that takes the map into a newer format, of the stored documents alone', async () => {
    const current = record(OLDER, [...DOCUMENTS, ASSET]);
    const write = await withKeptCopies(
      record(MAP_FORMAT_VERSION, [...DOCUMENTS, ASSET]),
      written(DOCUMENTS),
      current,
      storedFiles,
    );
    expect(write.record.suffixes).toEqual([...DOCUMENTS, ASSET, COPY]);
    const zip = await readMapZip(write.files.get(COPY) ?? new Uint8Array());
    expect(zip.ok && [...zip.texts]).toEqual(
      DOCUMENTS.map((suffix) => [suffix, `{"older":"${suffix}"}`]).sort(([a = ''], [b = '']) =>
        a < b ? -1 : 1,
      ),
    );
    expect(zip.ok && zip.assets.size).toBe(0);
  });

  it('refuses such a write that leaves a document in the older format', async () => {
    const current = record(OLDER, DOCUMENTS);
    const next = record(MAP_FORMAT_VERSION, DOCUMENTS);
    await expect(withKeptCopies(next, written(['.meta.json']), current, storedFiles)).rejects.toThrow(
      'holds every document',
    );
  });

  it('stays with the map through every later write, and is made once', async () => {
    const current = record(MAP_FORMAT_VERSION, [...DOCUMENTS, COPY]);
    const next = record(MAP_FORMAT_VERSION, DOCUMENTS);
    const write = await withKeptCopies(next, written(['.meta.json']), current, storedFiles);
    expect(write.record.suffixes).toEqual([...DOCUMENTS, COPY]);
    expect([...write.files.keys()]).toEqual(['.meta.json']);
    const again = await withKeptCopies(
      record(MAP_FORMAT_VERSION, [...DOCUMENTS, COPY]),
      new Map(),
      current,
      storedFiles,
    );
    expect(again.record.suffixes).toEqual([...DOCUMENTS, COPY]);
  });
});
