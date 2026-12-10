import {
  CATALOG_GAME_VERSION_HEADER,
  CATALOG_MAP_FORMAT_HEADER,
  catalogBrowseEntry,
  type MapTextLanguage,
} from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { encodePng } from '@open-northland/formats/png';
import {
  ASSET_MAX_BYTES,
  assetIdOf,
  decodeTerrain,
  MAX_MAP_DOCUMENT_BYTES,
  MAX_TEXT_CHARS,
  mapRulesFingerprint,
  ScriptDocument,
  TerrainDocument,
} from '@open-northland/map-format';
import { describe, expect, it, vi } from 'vitest';
import {
  apiBase,
  apiBaseUrl,
  CatalogInstallError,
  createInstalledMapStore,
  DEFAULT_API_URL,
  fetchCatalog,
  installAnnouncedCatalogMap,
  installCatalogEntry,
} from '../../../src/content/map-source/index.js';
import { verifyMapDocuments } from '../../../src/content/transfer/index.js';
import {
  API,
  briefingDocument,
  CATALOG_CONTENT_NAMES,
  catalogEntry,
  catalogServer,
  memoryInstalledStorage,
  metaDocument,
  scriptDocument,
  TINY_CATALOG_FINGERPRINT,
  TINY_FINGERPRINT,
  TINY_MAP,
  textsDocument,
  tinyMapOf,
} from '../../support/catalog-maps.js';
import { silentOggOpus } from '../../support/ogg-opus.js';

const PNG = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });

/** A body of `size` bytes streamed in one reused chunk, so a test can exceed a cap without holding it. */
function streamed(size: number): Response {
  const CHUNK = 1024 * 1024;
  const chunk = new Uint8Array(CHUNK);
  let left = size;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left <= 0) {
          controller.close();
          return;
        }
        controller.enqueue(left >= CHUNK ? chunk : chunk.subarray(0, left));
        left -= CHUNK;
      },
    }),
  );
}

/** A one-byte-per-cell lane of two cells. */
const TWO_CELL_LANE = { encoding: 'u8', data: 'AAA=' } as const;

/** A recording asset: two seconds of Ogg Opus. */
const RECORDING = silentOggOpus(2);
/** Two hours of 1-byte packets under granules that claim two seconds. */
const LYING_RECORDING = silentOggOpus(2 * 3600, 2);
const pictureAsset = {
  id: assetIdOf(PNG),
  type: 'image/png',
  bytes: PNG.length,
  width: 1,
  height: 1,
} as const;
const recordingAsset = { id: assetIdOf(RECORDING), type: 'audio/ogg', bytes: RECORDING.length } as const;

/** `document` as the same document of sub-map `subMap`. */
const inSubMap = <Doc extends { readonly header: object }>(document: Doc, subMap = 's1') => ({
  ...document,
  header: { ...document.header, subMap },
});
/** A sub-map's title in its meta document listing. */
const LISTED_SUB_MAP = { title: { pol: 'Jaskinia' } };

/** The four documents of map `mapId`'s sub-map `s1` as the catalogue serves them, by file name. */
function subMapFiles(mapId: string, strings = textsDocument(mapId)): Record<string, unknown> {
  return {
    [`${mapId}.sub-s1.terrain.json`]: inSubMap({ ...TINY_MAP, header: { ...TINY_MAP.header, map: mapId } }),
    [`${mapId}.sub-s1.script.json`]: inSubMap(scriptDocument(mapId)),
    [`${mapId}.sub-s1.texts.json`]: inSubMap(strings),
    [`${mapId}.sub-s1.briefing.json`]: inSubMap(briefingDocument(mapId)),
  };
}

/** The rules fingerprint the catalogue lists map `mapId` by when it holds the {@link subMapFiles}:
 *  the tiny terrain with an empty script, and its sub-map `s1`. */
function withSubMapFingerprint(mapId: string): string {
  const tiny = decodeTerrain(TerrainDocument.parse(TINY_MAP));
  return mapRulesFingerprint({ terrain: tiny, script: ScriptDocument.parse(scriptDocument(mapId)) }, [
    { id: 's1', terrain: tiny, script: ScriptDocument.parse(scriptDocument(mapId)) },
  ]);
}

/** A converted catalogue entry of one map that lists the map by `fingerprint`. */
function listedEntry(mapId: string, fingerprint: string) {
  const entry = catalogEntry(mapId);
  if (entry.conversion?.verdict !== 'ok') throw new Error('fixture');
  const maps = entry.conversion.maps.map((map) => ({
    ...map,
    fingerprint,
    index: { ...map.index, fingerprint },
  }));
  return { ...entry, conversion: { ...entry.conversion, maps } };
}

/** The install, its maps checked against the names a converted map's warnings read. */
const installChecked = (...[entry, options]: Parameters<typeof installCatalogEntry>) =>
  installCatalogEntry(entry, { names: CATALOG_CONTENT_NAMES, ...options });
const announcedChecked = (...[announced, services]: Parameters<typeof installAnnouncedCatalogMap>) =>
  installAnnouncedCatalogMap(announced, { names: CATALOG_CONTENT_NAMES, ...services });

function store() {
  const memory = memoryInstalledStorage();
  return { ...memory, store: createInstalledMapStore(memory.storage, { budget: null }) };
}

describe('the catalogue server address', () => {
  it('takes ?api= over the build default and refuses what is not a web address', () => {
    expect(apiBase('http://127.0.0.1:8790/')).toBe('http://127.0.0.1:8790');
    expect(apiBase('https://api.example.org/base//')).toBe('https://api.example.org/base');
    expect(apiBase('file:///etc')).toBeNull();
    expect(apiBase('https://x.org/?a=1')).toBeNull();
    expect(apiBase('')).toBeNull();
    expect(apiBaseUrl('?api=http%3A%2F%2F127.0.0.1%3A8790')).toBe('http://127.0.0.1:8790');
    expect(apiBaseUrl('?api=javascript:alert(1)')).toBe(DEFAULT_API_URL);
    expect(apiBaseUrl('')).toBe(DEFAULT_API_URL);
  });

  it('lists the entries this build reads and fails loudly when the server does not answer', async () => {
    const entry = catalogEntry('cn-a');
    const server: typeof fetch = async () =>
      Response.json([catalogBrowseEntry(entry), { id: 'cn-new-shape' }]);
    const listing = await fetchCatalog(API, server);
    expect(listing.entries.map((item) => item.id)).toEqual(['cn-a']);
    expect(listing.gameVersion).toBeNull();
    expect(listing.mapFormat).toBeNull();
    await expect(fetchCatalog(API, async () => new Response(null, { status: 503 }))).rejects.toThrow(/503/);
  });

  it('reads the release the server converts for, and drops a header that is no version', async () => {
    const named =
      (value: string): typeof fetch =>
      async () =>
        Response.json([], { headers: { [CATALOG_GAME_VERSION_HEADER]: value } });
    expect((await fetchCatalog(API, named('0.8.0'))).gameVersion).toBe('0.8.0');
    expect((await fetchCatalog(API, named('<html>oops</html>'))).gameVersion).toBeNull();
  });

  it('reads the map format the server converts in, and drops a header that is no format', async () => {
    const named =
      (value: string): typeof fetch =>
      async () =>
        Response.json([], { headers: { [CATALOG_MAP_FORMAT_HEADER]: value } });
    expect((await fetchCatalog(API, named('3'))).mapFormat).toBe(3);
    for (const value of ['0', '01', '1.5', '-1', '1e3', 'x']) {
      expect((await fetchCatalog(API, named(value))).mapFormat, value).toBeNull();
    }
  });
});

describe('installing a catalogue entry', () => {
  it('requires the listed assets and refuses one unlike its listing, without committing a partial pack', async () => {
    const entry = catalogEntry('cn-picture');
    const { store: target, records, files } = store();
    const suffix = `.asset-${pictureAsset.id}.png`;
    const meta = { 'cn-picture.meta.json': metaDocument('cn-picture', { assets: [pictureAsset] }) };
    const missing = catalogServer([entry], meta);
    await expect(installChecked(entry, { api: API, store: target, fetchImpl: missing })).rejects.toThrow(
      /404/,
    );
    expect(records.size).toBe(0);
    const unlike = catalogServer([entry], { ...meta, [`cn-picture${suffix}`]: new Uint8Array(PNG.length) });
    await expect(installChecked(entry, { api: API, store: target, fetchImpl: unlike })).rejects.toThrow(
      /listing/,
    );
    expect(records.size).toBe(0);
    const valid = catalogServer([entry], { ...meta, [`cn-picture${suffix}`]: PNG });
    const progress = vi.fn();
    await installChecked(entry, { api: API, store: target, fetchImpl: valid, onProgress: progress });
    expect(files.get(`cn-picture${suffix}`)).toEqual(new Uint8Array(PNG));
    expect(progress).toHaveBeenLastCalledWith({ done: 6, total: 6 });
  });

  it('stops sibling downloads and progress after a failed attempt so it can be retried', async () => {
    const entry = catalogEntry('cn-a');
    const { store: target, records } = store();
    const progress = vi.fn();
    let releaseRemaining = () => {};
    const remaining = new Promise<void>((resolve) => {
      releaseRemaining = resolve;
    });
    const signals: AbortSignal[] = [];
    const server: typeof fetch = async (input, init) => {
      if (init?.signal !== undefined && init.signal !== null) signals.push(init.signal);
      if (String(input).endsWith('/cn-a.terrain.json')) return new Response(null, { status: 500 });
      await remaining;
      return new Response(null, { status: 404 });
    };
    await expect(
      installChecked(entry, { api: API, store: target, fetchImpl: server, onProgress: progress }),
    ).rejects.toThrow(/500/);
    expect(signals).toHaveLength(5);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    const callsAfterFailure = progress.mock.calls.length;
    releaseRemaining();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(progress).toHaveBeenCalledTimes(callsAfterFailure);
    expect(records.size).toBe(0);
    await installChecked(entry, { api: API, store: target, fetchImpl: catalogServer([entry]) });
    expect([...records.keys()]).toEqual(['cn-a']);
  });

  it('does not commit an install cancelled after the final download', async () => {
    const entry = catalogEntry('cn-cancel');
    const { store: target, records } = store();
    const controller = new AbortController();
    await expect(
      installChecked(entry, {
        api: API,
        store: target,
        fetchImpl: catalogServer([entry]),
        signal: controller.signal,
        onProgress: ({ done, total }) => {
          if (done === total) controller.abort();
        },
      }),
    ).rejects.toThrow();
    expect(records.size).toBe(0);
  });

  it('stores a campaign with its sub maps, verified, and reports progress per file', async () => {
    const entry = catalogEntry('cn-pack', ['cn-pack', 'cn-pack-2']);
    const { store: target, records, files } = store();
    const progress = vi.fn();
    const picture = `.asset-${pictureAsset.id}.png`;
    const server = catalogServer([entry], {
      'cn-pack.meta.json': metaDocument('cn-pack', { picture: pictureAsset.id, assets: [pictureAsset] }),
      [`cn-pack${picture}`]: PNG,
    });
    const installed = await installChecked(entry, {
      api: API,
      store: target,
      fetchImpl: server,
      onProgress: progress,
      now: () => 5,
    });
    const documents = ['.terrain.json', '.script.json', '.meta.json', '.texts.json', '.briefing.json'];
    expect(installed.map((item) => [item.mapId, item.fingerprint, item.irVersion, item.suffixes])).toEqual([
      ['cn-pack', TINY_CATALOG_FINGERPRINT, IR_VERSION, [...documents, picture]],
      ['cn-pack-2', TINY_CATALOG_FINGERPRINT, IR_VERSION, documents],
    ]);
    expect(installed[0]?.index.provenance).toEqual({ kind: 'catalog', folder: 'cn-pack' });
    expect([...records.keys()]).toEqual(['cn-pack', 'cn-pack-2']);
    expect(files.has(`cn-pack${picture}`)).toBe(true);
    expect(progress).toHaveBeenLastCalledWith({ done: 11, total: 11 });
  });

  it('stores the four documents of every sub-map the meta document lists, each placed in its sub-map', async () => {
    const entry = listedEntry('cn-deep', withSubMapFingerprint('cn-deep'));
    const listed = LISTED_SUB_MAP;
    const meta = { 'cn-deep.meta.json': metaDocument('cn-deep', { subMaps: [{ id: 's1', ...listed }] }) };
    const subMap = subMapFiles('cn-deep');
    const { store: target, records, files } = store();
    const progress = vi.fn();
    const server = catalogServer([entry], { ...meta, ...subMap });
    const [record] = await installChecked(entry, {
      api: API,
      store: target,
      fetchImpl: server,
      onProgress: progress,
    });
    const subMapSuffixes = [
      '.sub-s1.terrain.json',
      '.sub-s1.script.json',
      '.sub-s1.texts.json',
      '.sub-s1.briefing.json',
    ];
    expect(record?.suffixes.filter((suffix) => suffix.startsWith('.sub-'))).toEqual(subMapSuffixes);
    expect(record?.fingerprint).toBe(withSubMapFingerprint('cn-deep'));
    expect(files.has('cn-deep.sub-s1.briefing.json')).toBe(true);
    expect(progress).toHaveBeenLastCalledWith({ done: 9, total: 9 });

    const { 'cn-deep.sub-s1.script.json': _script, ...withoutScript } = subMap;
    for (const served of [
      withoutScript,
      { ...subMap, 'cn-deep.sub-s1.texts.json': inSubMap(textsDocument('cn-deep'), 's2') },
      { ...subMap, 'cn-deep.sub-s1.briefing.json': briefingDocument('cn-deep') },
      // Two heights for one cell: the schema reads it, the lane decode refuses it.
      {
        ...subMap,
        'cn-deep.sub-s1.terrain.json': {
          ...(subMap['cn-deep.sub-s1.terrain.json'] as object),
          elevation: TWO_CELL_LANE,
        },
      },
    ]) {
      const { store: other, records: none } = store();
      await expect(
        installChecked(entry, {
          api: API,
          store: other,
          fetchImpl: catalogServer([entry], { ...meta, ...served }),
        }),
      ).rejects.toThrow(CatalogInstallError);
      expect(none.size).toBe(0);
    }
    const twice = metaDocument('cn-deep', {
      subMaps: [
        { id: 's1', ...listed },
        { id: 's1', ...listed },
      ],
    });
    const { store: other, records: none } = store();
    await expect(
      installChecked(entry, {
        api: API,
        store: other,
        fetchImpl: catalogServer([entry], { 'cn-deep.meta.json': twice, ...subMap }),
      }),
    ).rejects.toThrow(/twice/);
    expect(none.size).toBe(0);
    expect(records.size).toBe(1);
  });

  it('checks a map with a sub-map against the fingerprint of the whole copy, as the catalogue lists it', async () => {
    const files = {
      'cn-deep.meta.json': metaDocument('cn-deep', { subMaps: [{ id: 's1', ...LISTED_SUB_MAP }] }),
      ...subMapFiles('cn-deep'),
    };
    const install = (fingerprint: string, served: Record<string, unknown> = files) => {
      const entry = listedEntry('cn-deep', fingerprint);
      return installChecked(entry, {
        api: API,
        store: store().store,
        fetchImpl: catalogServer([entry], served),
      });
    };
    await expect(install(withSubMapFingerprint('cn-deep'))).resolves.toHaveLength(1);
    await expect(install(TINY_FINGERPRINT)).rejects.toThrow(/fingerprint/);
    const otherCave = inSubMap(
      scriptDocument('cn-deep', { places: [{ id: 'p1', kind: 'point', hx: 0, hy: 0 }] }),
    );
    await expect(
      install(withSubMapFingerprint('cn-deep'), { ...files, 'cn-deep.sub-s1.script.json': otherCave }),
    ).rejects.toThrow(/fingerprint/);
  });

  it("refuses a map whose documents, its sub-maps' included, pass the format's cap together", async () => {
    const entry = listedEntry('cn-big', withSubMapFingerprint('cn-big'));
    const meta = metaDocument('cn-big', { subMaps: [{ id: 's1', ...LISTED_SUB_MAP }] });
    // Texts of `full` records as long as the format lets one be, then one of `rest` characters.
    const texts = (full: number, rest: number) =>
      textsDocument('cn-big', {
        ...Object.fromEntries(
          Array.from({ length: full }, (_, at) => [`t${at}`, { pol: 'x'.repeat(MAX_TEXT_CHARS) }]),
        ),
        [`t${full}`]: { pol: 'x'.repeat(rest) },
      });
    const HALF_RECORDS = MAX_MAP_DOCUMENT_BYTES / 2 / MAX_TEXT_CHARS;
    // Two halves, each far under the cap on one file, so only the cap on all of them refuses.
    const served = (full: number, rest: number): Record<string, unknown> => ({
      'cn-big.meta.json': meta,
      'cn-big.texts.json': texts(HALF_RECORDS, 1),
      ...subMapFiles('cn-big', texts(full, rest)),
    });
    const sizeOf = (documents: Record<string, unknown>): number =>
      Object.values(documents).reduce<number>(
        (bytes, document) => bytes + JSON.stringify(document).length,
        0,
      );
    // The documents the server fills in itself: the terrain, the script and the briefing.
    const own = {
      terrain: tinyMapOf('cn-big'),
      script: scriptDocument('cn-big'),
      briefing: briefingDocument('cn-big'),
    };
    const sizeAt = (full: number, rest: number) => sizeOf(own) + sizeOf(served(full, rest));
    // The sub-map's full records, then the last one's characters, that fill the cap exactly.
    const perRecord = sizeAt(1, 1) - sizeAt(0, 1);
    let full = Math.floor((MAX_MAP_DOCUMENT_BYTES - sizeAt(0, 1)) / perRecord);
    // A later record's id has more digits than the first one's, so the estimate may overshoot.
    while (sizeAt(full, 1) > MAX_MAP_DOCUMENT_BYTES) full--;
    // The last record keeps room for one character more, so only the cap refuses that.
    while (MAX_MAP_DOCUMENT_BYTES - sizeAt(full, 1) >= MAX_TEXT_CHARS - 1) full++;
    const rest = 1 + MAX_MAP_DOCUMENT_BYTES - sizeAt(full, 1);
    expect(sizeAt(full, rest)).toBe(MAX_MAP_DOCUMENT_BYTES);
    const { store: target, records } = store();
    const install = (documents: Record<string, unknown>) =>
      installChecked(entry, { api: API, store: target, fetchImpl: catalogServer([entry], documents) });
    await expect(install(served(full, rest + 1))).rejects.toThrow(/size/);
    expect(records.size).toBe(0);
    await install(served(full, rest));
    expect([...records.keys()]).toEqual(['cn-big']);
  });

  it("refuses a map the game's loader would refuse at its start, past the documents' shapes", async () => {
    const entry = catalogEntry('cn-twice');
    const seat = { seat: 0, control: 'human', tribe: 'viking', color: 'blue' } as const;
    const twice = scriptDocument('cn-twice', { seats: [seat, seat] });
    const { store: target, records } = store();
    await expect(
      installChecked(entry, {
        api: API,
        store: target,
        fetchImpl: catalogServer([entry], { 'cn-twice.script.json': twice }),
      }),
    ).rejects.toThrow(/refused at identity/);
    expect(records.size).toBe(0);
  });

  it('records the languages the catalogue lists, the ones an update compares', async () => {
    const base = catalogEntry('cn-tr');
    if (base.conversion?.verdict !== 'ok') throw new Error('fixture');
    const languages: MapTextLanguage[] = ['pol', 'chs'];
    const maps = base.conversion.maps.map((map) => ({ ...map, languages }));
    const entry = { ...base, conversion: { ...base.conversion, maps } };
    const { store: target } = store();
    const installed = await installChecked(entry, {
      api: API,
      store: target,
      fetchImpl: catalogServer([entry], {
        'cn-tr.texts.json': textsDocument('cn-tr', { t0: { pol: 'Wyspa', chs: '岛屿' } }),
      }),
    });
    expect(installed.map((record) => record.languages)).toEqual([['pol', 'chs']]);
    expect((await target.list()).map((record) => record.languages)).toEqual([['pol', 'chs']]);
  });

  it('refuses a conversion for another game version, a mismatched fingerprint and a broken sidecar', async () => {
    const { store: target, records } = store();
    const other = catalogEntry('cn-a');
    if (other.conversion?.verdict !== 'ok') throw new Error('fixture');
    const older = { ...other, conversion: { ...other.conversion, irVersion: IR_VERSION - 1 } };
    await expect(
      installChecked(older, { api: API, store: target, fetchImpl: catalogServer([older]) }),
    ).rejects.toThrow(CatalogInstallError);
    const lying = {
      ...other,
      conversion: {
        ...other.conversion,
        maps: other.conversion.maps.map((map) => ({ ...map, fingerprint: 'e'.repeat(64) })),
      },
    };
    await expect(
      installChecked(lying, { api: API, store: target, fetchImpl: catalogServer([lying]) }),
    ).rejects.toThrow(/fingerprint/);
    const broken = catalogServer([other], { 'cn-a.texts.json': { pol: 'not a table' } });
    await expect(installChecked(other, { api: API, store: target, fetchImpl: broken })).rejects.toThrow(
      /refused at parse/,
    );
    const pending = catalogEntry('cn-p', [], { conversion: { verdict: 'pending' } });
    await expect(
      installChecked(pending, { api: API, store: target, fetchImpl: catalogServer([]) }),
    ).rejects.toThrow(/no converted maps/);
    expect(records.size).toBe(0);
  });

  it('stores the recordings the meta document lists, each within its type`s cap', async () => {
    const entry = catalogEntry('cn-voiced');
    const recording = `.asset-${recordingAsset.id}.ogg`;
    const meta = { 'cn-voiced.meta.json': metaDocument('cn-voiced', { assets: [recordingAsset] }) };
    const { store: target, files } = store();
    const [record] = await installChecked(entry, {
      api: API,
      store: target,
      fetchImpl: catalogServer([entry], { ...meta, [`cn-voiced${recording}`]: RECORDING }),
    });
    expect(record?.suffixes).toContain(recording);
    expect(files.get(`cn-voiced${recording}`)).toEqual(RECORDING);

    const documents = catalogServer([entry], meta);
    const long: typeof fetch = async (input) =>
      String(input).endsWith('.ogg') ? streamed(ASSET_MAX_BYTES['audio/ogg'] + 1) : documents(input);
    const { store: other, records } = store();
    await expect(installChecked(entry, { api: API, store: other, fetchImpl: long })).rejects.toThrow(
      /size limit/,
    );
    expect(records.size).toBe(0);

    const lying = { ...recordingAsset, id: assetIdOf(LYING_RECORDING), bytes: LYING_RECORDING.length };
    const lyingMeta = { 'cn-voiced.meta.json': metaDocument('cn-voiced', { assets: [lying] }) };
    const lyingFile = { [`cn-voiced.asset-${lying.id}.ogg`]: LYING_RECORDING };
    const { store: third, records: none } = store();
    await expect(
      installChecked(entry, {
        api: API,
        store: third,
        fetchImpl: catalogServer([entry], { ...lyingMeta, ...lyingFile }),
      }),
    ).rejects.toThrow(/not a bounded Ogg Opus/);
    expect(none.size).toBe(0);
  });

  it("fetches a room's announced map only when the server has that exact conversion", async () => {
    const entry = catalogEntry('cn-a');
    const announced = {
      entryId: 'cn-a',
      mapId: 'cn-a',
      fingerprint: TINY_CATALOG_FINGERPRINT,
      irVersion: IR_VERSION,
    };
    const services = { api: API, fetchImpl: catalogServer([entry]) };
    const { store: target } = store();
    expect((await announcedChecked(announced, { ...services, store: target }))?.fingerprint).toBe(
      TINY_CATALOG_FINGERPRINT,
    );
    expect(
      await announcedChecked(
        { ...announced, fingerprint: 'e'.repeat(64) },
        { ...services, store: store().store },
      ),
    ).toBeNull();
    expect(
      await announcedChecked(
        { ...announced, irVersion: IR_VERSION + 1 },
        { ...services, store: store().store },
      ),
    ).toBeNull();
    expect(await announcedChecked(announced, { ...services, store: null })).toBeNull();
  });

  it("installs a room's announced map with a sub-map by the catalogue's fingerprint, for the room to match", async () => {
    const fingerprint = withSubMapFingerprint('cn-deep');
    const entry = listedEntry('cn-deep', fingerprint);
    const meta = metaDocument('cn-deep', { subMaps: [{ id: 's1', ...LISTED_SUB_MAP }] });
    const fetchImpl = catalogServer([entry], { 'cn-deep.meta.json': meta, ...subMapFiles('cn-deep') });
    const announced = { entryId: 'cn-deep', mapId: 'cn-deep', fingerprint, irVersion: IR_VERSION };
    const installed = await announcedChecked(announced, {
      api: API,
      fetchImpl,
      store: store().store,
    });
    const room = verifyMapDocuments('cn-deep', TINY_MAP, scriptDocument('cn-deep'), {
      texts: null,
      briefing: null,
      meta,
    }).fingerprint;
    expect(installed?.fingerprint).toBe(room);
    expect(room).not.toBe(fingerprint);
  });
});
