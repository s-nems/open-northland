import { SubMapId } from '@open-northland/data';
import {
  assetIdOf,
  MAP_DOCUMENT_SUFFIXES,
  MAX_MAP_DOCUMENT_BYTES,
  type MapDocumentKind,
  SUB_MAP_DOCUMENTS,
  subMapDocumentSuffix,
} from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pngHeaded } from '../../../../content/test/support/png-head.js';
import { CONTENT_NAMES, HEIGHT, MAP_ID, storedFiles, WIDTH } from '../../../../editor/test/fixtures/map.js';
import { loadMapDocuments as loadServed } from '../../../src/editor/save/documents.js';

/** The text each document of the served map answers with, and the bytes of each served file after the
 *  map id; an absent one is a 404, and a `broken` one fails to read. */
const served = {
  documents: {} as Partial<Record<string, string>>,
  files: new Map<string, Uint8Array<ArrayBuffer>>(),
  broken: new Set<string>(),
};

/** The served map's files, as its store answers the paths of the map source. */
async function serve(path: string): Promise<Response> {
  const kind = (Object.keys(MAP_DOCUMENT_SUFFIXES) as MapDocumentKind[]).find(
    (candidate) => path === `/maps/${MAP_ID}${MAP_DOCUMENT_SUFFIXES[candidate]}`,
  );
  const suffix = path.slice(`/maps/${MAP_ID}`.length);
  if (served.broken.has(suffix)) throw new TypeError('Failed to fetch');
  const body = kind === undefined ? served.files.get(suffix) : served.documents[kind];
  return body === undefined ? new Response(null, { status: 404 }) : new Response(body);
}

/** The bytes UTF-8 writes '€' in. */
const WIDE_BYTES = 3;

const loadMapDocuments = (mapId: string, content: typeof CONTENT_NAMES) =>
  loadServed(mapId, content, serve, false);

/** The fixture's main map as a store serves it, its meta listing `assets`. */
function mainMap(assets: readonly unknown[] = []): Record<MapDocumentKind, string> {
  const { documents } = storedFiles();
  const meta = JSON.parse(documents.meta ?? '{}') as { subMaps: unknown[] };
  return { ...documents, meta: JSON.stringify({ ...meta, subMaps: [], assets }) } as Record<
    MapDocumentKind,
    string
  >;
}

describe('loadMapDocuments', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    served.files.clear();
    served.broken.clear();
  });

  it('opens the served documents of a map', async () => {
    served.documents = mainMap();
    const loaded = await loadMapDocuments(MAP_ID, CONTENT_NAMES);
    expect(loaded.map?.main.terrain).toMatchObject({ width: WIDTH, height: HEIGHT });
    expect(loaded.map?.main.script.header.map).toBe(MAP_ID);
    expect(loaded.map?.meta.header.document).toBe('meta');
  });

  it('opens no map whose texts carry a language this build does not know, and names it', async () => {
    const documents = mainMap();
    const meta = JSON.parse(documents.meta) as { language: string };
    served.documents = { ...documents, meta: JSON.stringify({ ...meta, language: 'fra' }) };
    expect(await loadMapDocuments(MAP_ID, CONTENT_NAMES)).toEqual({
      map: null,
      missing: [],
      language: 'fra',
    });
  });

  it('opens the files of the assets the meta lists, and none it does not list', async () => {
    const picture = pngHeaded(1, 1, 1);
    const recording = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 2]);
    const missing = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 3]);
    const unlisted = pngHeaded(1, 1, 4);
    const pictureId = assetIdOf(picture);
    const recordingId = assetIdOf(recording);
    const missingId = assetIdOf(missing);
    const unlistedId = assetIdOf(unlisted);
    served.documents = mainMap([
      { id: pictureId, type: 'image/png', bytes: picture.length, width: 1, height: 1 },
      { id: recordingId, type: 'audio/ogg', bytes: recording.length },
      { id: missingId, type: 'audio/ogg', bytes: missing.length },
    ]);
    served.files.set(`.asset-${pictureId}.png`, picture);
    served.files.set(`.asset-${recordingId}.ogg`, recording);
    served.files.set(`.asset-${unlistedId}.png`, unlisted);
    const loaded = await loadMapDocuments(MAP_ID, CONTENT_NAMES);
    const assets = loaded.map === null ? new Map() : loaded.assets;
    expect(assets.get(pictureId)).toEqual({ type: 'image/png', bytes: picture });
    expect(assets.get(recordingId)).toEqual({ type: 'audio/ogg', bytes: recording });
    // A listed file the store lacks opens as missing, and the store's other files stay unread.
    expect(assets.get(missingId)).toBeUndefined();
    expect(assets.get(unlistedId)).toBeUndefined();
  });

  it('opens the map with a file the store holds wrongly or cannot read as missing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const png = (last: number) => pngHeaded(1, 1, last);
    const [kept, longer, other, broken] = [png(1), png(2), png(3), png(4)];
    const listed = (bytes: Uint8Array) => ({
      id: assetIdOf(bytes),
      type: 'image/png',
      bytes: bytes.length,
      width: 1,
      height: 1,
    });
    served.documents = mainMap([kept, longer, other, broken].map(listed));
    const stored = (bytes: Uint8Array, held: Uint8Array<ArrayBuffer>) =>
      served.files.set(`.asset-${assetIdOf(bytes)}.png`, held);
    stored(kept, kept);
    // Far more bytes than the meta document lists; bytes of the listed length that hash otherwise.
    stored(longer, new Uint8Array(4 * 1024 * 1024));
    stored(other, png(5));
    served.broken.add(`.asset-${assetIdOf(broken)}.png`);
    const loaded = await loadMapDocuments(MAP_ID, CONTENT_NAMES);
    const assets = loaded.map === null ? new Map() : loaded.assets;
    expect(assets.get(assetIdOf(kept))?.bytes).toEqual(kept);
    expect([longer, other, broken].map((bytes) => assets.get(assetIdOf(bytes)))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    // Each file left out is said in the diagnostics, by its id.
    const said = diag.entries().map((entry) => entry.message);
    for (const bytes of [longer, other, broken])
      expect(said.some((message) => message.includes(assetIdOf(bytes)))).toBe(true);
  });

  it('opens a map with the sub-maps its meta lists, and none whose sub-map is not there', async () => {
    const { documents, subMaps } = storedFiles();
    served.documents = documents;
    for (const [subMap, texts] of subMaps) {
      for (const kind of SUB_MAP_DOCUMENTS) {
        const text = texts[kind];
        if (text !== undefined)
          served.files.set(
            subMapDocumentSuffix(SubMapId.parse(subMap), kind),
            new TextEncoder().encode(text),
          );
      }
    }
    const loaded = await loadMapDocuments(MAP_ID, CONTENT_NAMES);
    expect([...(loaded.map?.subMaps.keys() ?? [])]).toEqual([...subMaps.keys()]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [first] = subMaps.keys();
    if (first === undefined) throw new Error('the fixture holds no sub-map');
    const script = subMapDocumentSuffix(SubMapId.parse(first), 'script');
    served.files.delete(script);
    expect(await loadMapDocuments(MAP_ID, CONTENT_NAMES)).toEqual({
      map: null,
      missing: [`${MAP_ID}${script}`],
    });
  });

  it('opens nothing of a map that is not there, and names none of its files', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    served.documents = {};
    expect(await loadMapDocuments(MAP_ID, CONTENT_NAMES)).toEqual({ map: null, missing: [] });
    const { script: _, ...scriptless } = mainMap();
    served.documents = scriptless;
    expect(await loadMapDocuments(MAP_ID, CONTENT_NAMES)).toEqual({
      map: null,
      missing: [`${MAP_ID}${MAP_DOCUMENT_SUFFIXES.script}`],
    });
  });

  it('opens no map whose documents are past what the game loads, and names their size', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { texts: _, ...documents } = mainMap();
    // A character UTF-8 writes in three bytes: the fewest characters past the cap.
    const wide = '€'.repeat(Math.floor(MAX_MAP_DOCUMENT_BYTES / WIDE_BYTES) + 1);
    served.documents = { ...documents, texts: wide };
    const encoder = new TextEncoder();
    const bytes = Object.values(documents).reduce(
      (total, text) => total + encoder.encode(text).length,
      wide.length * WIDE_BYTES,
    );
    expect(await loadMapDocuments(MAP_ID, CONTENT_NAMES)).toEqual({
      map: null,
      missing: [],
      tooLarge: bytes,
    });
  });

  it('refuses a terrain that names more cells than its lanes hold, and does not throw', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const documents = mainMap();
    const terrain = JSON.parse(documents.terrain) as Record<string, unknown>;
    served.documents = { ...documents, terrain: JSON.stringify({ ...terrain, width: 1000, height: 1000 }) };
    expect((await loadMapDocuments(MAP_ID, CONTENT_NAMES)).map).toBeNull();
    served.documents = { ...documents, terrain: '{"width": 1e9' };
    expect((await loadMapDocuments(MAP_ID, CONTENT_NAMES)).map).toBeNull();
  });
});
