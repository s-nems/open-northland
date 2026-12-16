import { IR_VERSION } from '@open-northland/data/ir-version';
import { type MapSave, saveMap } from '@open-northland/editor/io';
import { groundRules } from '@open-northland/editor/terrain';
import { encodePcx } from '@open-northland/formats/pcx';
import { MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/map-format';
import { DEFAULT_IMPORT_LIMITS } from '@open-northland/map-import';
import { mapZip } from '@open-northland/map-import/map-zip';
import { zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { LOWERING } from '../../../../editor/test/io/support.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import { encodeC2m } from '../../../../formats/test/fixtures/c2m.js';
import { rampPalette } from '../../../../formats/test/fixtures/palette.js';
import { CONVERSION_VIEW, plaintextMap } from '../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../map-import/test/support/opus.js';
import { type PreparedLocalImport, prepareLocalImport } from '../../../src/content/local-import/convert.js';
import { checkedLocalInput, type LocalMapInput } from '../../../src/content/local-import/input.js';
import { installLocalMap, reconvertLocalMap } from '../../../src/content/local-import/install.js';
import { MapStorageFullError } from '../../../src/content/map-source/installed.js';
import { createMapSourceRegistry } from '../../../src/content/map-source/sources.js';
import { createInstalledMapStore } from '../../../src/content/map-source/store.js';
import { openBlankMap } from '../../../src/editor/save/open.js';
import { subMissionPool } from '../../../src/entries/map/sub-missions.js';
import { COPY_ID, copiedModel, MADE, PACK, SAVED } from '../../editor/save/support.js';
import { memoryInstalledStorage } from '../../support/catalog-maps.js';

/** The source a converted import kept, which the editor maps of this suite do not have. */
function sourceOf(prepared: PreparedLocalImport): NonNullable<PreparedLocalImport['source']> {
  if (prepared.source === null) throw new Error('Expected a converted map');
  return prepared.source;
}

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function bytes(name = 'Pierwsza') {
  return Object.fromEntries(
    Object.entries(plaintextMap(name)).map(([path, value]) => [
      path,
      typeof value === 'string' ? new TextEncoder().encode(value) : value,
    ]),
  );
}
function input(name = 'Pierwsza'): LocalMapInput {
  return { kind: 'archive', name: 'map.zip', file: new Blob([new Uint8Array(zipSync(bytes(name)))]) };
}
/** `save` as the editor's exported zip. */
function zipOf(save: MapSave): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>();
  for (const [suffix, text] of save.documents) files.set(suffix, encoder.encode(text));
  for (const [suffix, bytes] of save.assets) files.set(suffix, bytes);
  return mapZip(COPY_ID, files);
}

/** A map as the editor exports it: the fixture map's documents in the map format's zip. */
function editorZip(): Uint8Array<ArrayBuffer> {
  const save = saveMap(copiedModel(), [], null, {
    stamp: SAVED,
    assetFile: () => undefined,
    content: LOWERING,
  });
  if (save === null) throw new Error('the editor fixture wrote no map');
  return zipOf(save);
}

/** A map the editor made new, whose texts document holds no text yet: its title is in its meta. */
function blankEditorZip(): Uint8Array<ArrayBuffer> {
  const opened = openBlankMap(
    { kind: 'skirmish', size: { width: 60, height: 70 }, ground: 'mud 2x2', title: { pol: 'Pusta mapa' } },
    groundRules(GROUND_VIEW, GROUND_TRANSITIONS),
    'pol',
    1,
    () => ({ id: COPY_ID, made: MADE, pack: PACK }),
  );
  if (opened === null) throw new Error('the editor made no blank map');
  const save = saveMap(opened.model, [], null, {
    stamp: SAVED,
    assetFile: () => undefined,
    content: LOWERING,
  });
  if (save === null) throw new Error('the editor wrote no map');
  return zipOf(save);
}
const convert = (
  request: Parameters<typeof import('../../../src/content/local-import/client.js').convertLocalMap>[0],
) => prepareLocalImport(request.input, { ...request, opus: testOpus });

describe('local conversion and retained sources', () => {
  it("reads an editor's map zip as an editor map, keeping its id and documents", async () => {
    const prepared = await prepareLocalImport(
      { kind: 'archive', name: 'map.zip', file: new Blob([editorZip()]) },
      { view: CONVERSION_VIEW, opus: testOpus, installedAt: 1 },
    );
    expect(prepared.source).toBeNull();
    expect(prepared.maps).toHaveLength(1);
    expect(prepared.maps[0]?.record).toMatchObject({
      source: 'editor',
      mapId: COPY_ID,
      entryId: COPY_ID,
      mapFormat: MAP_FORMAT_VERSION,
    });

    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const installed = await installLocalMap(
      { kind: 'archive', name: 'map.zip', file: new Blob([editorZip()]) },
      { store, view: CONVERSION_VIEW, convert, now: () => 1 },
    );
    expect(installed.source).toBeNull();
    expect((await store.list()).map((record) => [record.mapId, record.source])).toEqual([
      [COPY_ID, 'editor'],
    ]);
  });

  it('reads a map the editor made new, whose texts document holds no text yet', async () => {
    const zip = blankEditorZip();
    const prepared = await prepareLocalImport(
      { kind: 'archive', name: 'map.zip', file: new Blob([zip]) },
      { view: CONVERSION_VIEW, opus: testOpus, installedAt: 1 },
    );
    expect(prepared.source).toBeNull();
    expect(prepared.maps[0]?.record).toMatchObject({
      source: 'editor',
      mapId: COPY_ID,
      languages: [],
    });

    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const installed = await installLocalMap(
      { kind: 'archive', name: 'map.zip', file: new Blob([zip]) },
      { store, view: CONVERSION_VIEW, convert, now: () => 1 },
    );
    expect(installed.maps[0]?.record.editor?.check.refused).toEqual([]);
    expect((await store.list()).map((record) => record.mapId)).toEqual([COPY_ID]);
  });

  it('imports synthetic ZIP, editor export and folder with user provenance', async () => {
    const files = bytes();
    const inputs: LocalMapInput[] = [
      input(),
      { kind: 'archive', name: 'map.c2m', file: new Blob([new Uint8Array(encodeC2m(files))]) },
      {
        kind: 'folder',
        name: 'map',
        files: Object.entries(files).map(([path, data]) => ({
          path,
          file: new Blob([new Uint8Array(data)]),
        })),
      },
    ];
    for (const source of inputs) {
      const result = await prepareLocalImport(source, {
        view: CONVERSION_VIEW,
        opus: testOpus,
        installedAt: 1,
      });
      expect(result.maps).toHaveLength(1);
      expect(result.maps[0]?.record.index.provenance?.kind).toBe('user');
      expect(result.maps[0]?.record.languages).toEqual(['pol']);
      expect(JSON.parse(new TextDecoder().decode(result.maps[0]?.files.get('.terrain.json')))).toMatchObject({
        width: 2,
        height: 1,
      });
      expect(sourceOf(result).input).toEqual(checkedLocalInput(source));
    }
  });

  it('rejects folder paths and declared sizes before reading a blob', () => {
    const largest = new Blob();
    Object.defineProperty(largest, 'size', { value: DEFAULT_IMPORT_LIMITS.entryBytes });
    expect(
      checkedLocalInput({ kind: 'folder', name: 'map', files: [{ path: 'map.dat', file: largest }] }),
    ).toMatchObject({ files: [{ path: 'map.dat' }] });
    const oversized = new Blob();
    Object.defineProperty(oversized, 'size', { value: DEFAULT_IMPORT_LIMITS.entryBytes + 1 });
    expect(() =>
      checkedLocalInput({ kind: 'folder', name: 'map', files: [{ path: 'map.dat', file: oversized }] }),
    ).toThrow(/limit/);
    expect(() =>
      checkedLocalInput({ kind: 'folder', name: 'map', files: [{ path: '../map.dat', file: new Blob() }] }),
    ).toThrow(/relative/);
  });

  it('refreshes text without duplicating the map and retains the latest input', async () => {
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const first = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert, now: () => 1 });
    const next = await installLocalMap(input('Druga'), {
      store,
      view: CONVERSION_VIEW,
      convert,
      now: () => 2,
    });
    expect(sourceOf(next).record.entryId).toBe(sourceOf(first).record.entryId);
    expect(sourceOf(next).record.fingerprint).not.toBe(sourceOf(first).record.fingerprint);
    expect((await store.list()).map((map) => map.mapId)).toEqual(first.maps.map((map) => map.record.mapId));
    expect((await store.readSource(sourceOf(first).record.entryId))?.record).toEqual(sourceOf(next).record);
  });

  it('rebuilds from retained input even when the old generated record cannot be parsed', async () => {
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const first = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert });
    const entryId = sourceOf(first).record.entryId;
    for (const map of first.maps)
      backing.records.set(map.record.mapId, { ...map.record, index: { obsolete: true } });
    expect(await store.list()).toEqual([]);
    const restored = await reconvertLocalMap(entryId, { store, view: CONVERSION_VIEW, convert });
    expect(restored.maps.map((map) => map.record.mapId)).toEqual(first.maps.map((map) => map.record.mapId));
    expect(restored.maps[0]?.record.irVersion).toBe(IR_VERSION);
    expect((await store.list()).every((record) => record.irVersion === IR_VERSION)).toBe(true);
    await store.remove(entryId);
    expect(await store.sources()).toEqual([]);
    expect(backing.files.size).toBe(0);
  });

  it('reads source metadata and input as one storage snapshot during replacement', async () => {
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const first = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert });
    const captured = deferred();
    const release = deferred();
    const reader = createInstalledMapStore(
      {
        ...backing.storage,
        readSource: async (entryId) => {
          const pair = await backing.storage.readSource(entryId);
          captured.resolve();
          await release.promise;
          return pair;
        },
      },
      { budget: null },
    );
    const reading = reader.readSource(sourceOf(first).record.entryId);
    await captured.promise;
    await installLocalMap(input('Replacement'), { store, view: CONVERSION_VIEW, convert });
    release.resolve();
    const retained = await reading;
    expect(retained?.record).toEqual(sourceOf(first).record);
    if (retained === null) throw new Error('Missing retained source');
    const rebuilt = await prepareLocalImport(retained.input, {
      view: CONVERSION_VIEW,
      opus: testOpus,
      previous: retained.record,
      installedAt: 3,
    });
    expect(sourceOf(rebuilt).record.fingerprint).toBe(sourceOf(first).record.fingerprint);
  });

  it('counts retained bytes, protects local entries and preserves the old pack on failure', async () => {
    const backing = memoryInstalledStorage();
    const prepared = await prepareLocalImport(input(), {
      view: CONVERSION_VIEW,
      opus: testOpus,
      installedAt: 1,
    });
    const cost =
      sourceOf(prepared).record.size + prepared.maps.reduce((sum, map) => sum + map.record.size, 0);
    const store = createInstalledMapStore(backing.storage, { budget: cost });
    await store.install(sourceOf(prepared).record.entryId, prepared.maps, sourceOf(prepared));
    await expect(
      installLocalMap(input('Bardzo dluga nowa nazwa'), { store, view: CONVERSION_VIEW, convert }),
    ).rejects.toBeInstanceOf(MapStorageFullError);
    expect((await store.readSource(sourceOf(prepared).record.entryId))?.record).toEqual(
      sourceOf(prepared).record,
    );
    await expect(
      installLocalMap(
        { kind: 'archive', name: 'bad.zip', file: new Blob(['bad']) },
        { store, view: CONVERSION_VIEW, convert },
      ),
    ).rejects.toThrow();
    expect(await store.list()).toEqual(prepared.maps.map((map) => map.record));
    const [firstMap] = prepared.maps;
    if (firstMap === undefined) throw new Error('Missing converted fixture');
    const catalog = {
      ...firstMap.record,
      entryId: 'catalog',
      mapId: 'catalog',
      index: {
        ...firstMap.record.index,
        id: 'catalog',
        provenance: { kind: 'catalog' as const, folder: 'catalog' },
      },
    };
    await expect(
      store.install('catalog', [{ record: catalog, files: firstMap.files }]),
    ).rejects.toBeInstanceOf(MapStorageFullError);
  });
  it('keeps and serves the converted pictures and recordings with the generated files', async () => {
    const files = bytes();
    files['mission.inc'] = new TextEncoder().encode('[MissionData]\nresult "PlayCutscene" 0 1\n');
    files['text/pol/briefings/briefings.txt'] = new TextEncoder().encode(
      '[blockstart:0]\nText\n[blockend:0]',
    );
    files['text/pol/briefings/0000.hlt'] = new TextEncoder().encode(
      '<onscreencallback:2000,1,0>\n<picture:$local$\\graphics\\map.pcx>',
    );
    // Two silent samples of mono 8-bit PCM at 22050 Hz, which convert to a recording.
    files['sfx/pol/0001.wav'] = Uint8Array.from(
      'RIFF&\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x22\x56\0\0\0\0\0\0\x01\0\x08\0data\x02\0\0\0\x80\x80',
      (c) => c.charCodeAt(0),
    );
    files['text/pol/briefings/graphics/map.pcx'] = encodePcx({
      width: 2,
      height: 1,
      pixels: new Uint8Array([1, 2]),
      palette: rampPalette(),
    });
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const prepared = await installLocalMap(
      { kind: 'archive', name: 'pictured.zip', file: new Blob([new Uint8Array(zipSync(files))]) },
      { store, view: CONVERSION_VIEW, convert },
    );
    const [map] = prepared.maps;
    if (map === undefined) throw new Error('Missing pictured map');
    const picture = map.record.suffixes.find((suffix) => suffix.endsWith('.png'));
    const response = await store.fetchFor(map.record)(`/maps/${map.record.mapId}${picture}`);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await response.arrayBuffer()).slice(1, 4)).toEqual(new TextEncoder().encode('PNG'));
    const recording = map.record.suffixes.find((suffix) => suffix.endsWith('.ogg'));
    const voice = await store.fetchFor(map.record)(`/maps/${map.record.mapId}${recording}`);
    expect(voice.headers.get('content-type')).toBe('audio/ogg');
    expect(map.record.index.narration).toEqual(['pol']);
    expect(map.record.size).toBe([...map.files.values()].reduce((sum, data) => sum + data.byteLength, 0));
    await store.remove(map.record.entryId);
    expect(backing.files.size).toBe(0);
  });

  it('uses the retained source identity after decoder changes, including a renamed archive', async () => {
    const first = await prepareLocalImport(input(), {
      view: CONVERSION_VIEW,
      opus: testOpus,
      installedAt: 1,
    });
    const entryId = 'user-previous-decoder';
    const previous = {
      ...sourceOf(first).record,
      entryId,
      maps: sourceOf(first).record.maps.map((map, i) => ({ ...map, mapId: `${entryId}-${i + 1}` })),
    };
    const renamed = { ...input(), name: 'renamed.zip' };
    const result = await prepareLocalImport(renamed, {
      view: CONVERSION_VIEW,
      opus: testOpus,
      installedAt: 2,
      knownSources: [previous],
    });
    expect(sourceOf(result).record.entryId).toBe(entryId);
    expect(sourceOf(result).record.maps).toEqual(previous.maps);
    const again = await prepareLocalImport(sourceOf(result).input, {
      view: CONVERSION_VIEW,
      opus: testOpus,
      installedAt: 3,
      previous: sourceOf(result).record,
    });
    expect(sourceOf(again).record.maps).toEqual(previous.maps);
  });

  it('serializes budget decisions made by two stores sharing storage', async () => {
    const backing = memoryInstalledStorage();
    const prepared = await prepareLocalImport(input(), {
      view: CONVERSION_VIEW,
      opus: testOpus,
      installedAt: 1,
    });
    const [map] = prepared.maps;
    if (map === undefined) throw new Error('Missing fixture');
    const cost = sourceOf(prepared).record.size + map.record.size;
    const store = () => createInstalledMapStore(backing.storage, { budget: cost });
    const otherId = 'user-second';
    const otherMapId = `${otherId}-1`;
    const second = {
      record: {
        ...map.record,
        entryId: otherId,
        mapId: otherMapId,
        index: { ...map.record.index, id: otherMapId },
      },
      files: map.files,
    };
    const source = {
      ...sourceOf(prepared),
      record: {
        ...sourceOf(prepared).record,
        entryId: otherId,
        maps: [{ folder: 'map', mapId: otherMapId }],
      },
    };
    const results = await Promise.allSettled([
      store().install(sourceOf(prepared).record.entryId, prepared.maps, sourceOf(prepared)),
      store().install(otherId, [second], source),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(await store().sources()).toHaveLength(1);
  });
  it('routes a local map through stored files without announcing a catalogue reference', async () => {
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const prepared = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert });
    const registry = createMapSourceRegistry({
      store: () => store,
      shipped: async () => [],
      running: { build: null, pack: null, irVersion: IR_VERSION },
    });
    const [source] = await registry.sources();
    if (source === undefined) throw new Error('Missing local source');
    expect(source.catalog).toBeUndefined();
    expect(source.local?.entryId).toBe(sourceOf(prepared).record.entryId);
    const files = await registry.fetchFor(source.entry.id);
    expect(await (await files(`/maps/${source.entry.id}.terrain.json`)).json()).toMatchObject({
      width: 2,
      height: 1,
    });
    const shipped = { entry: { ...source.entry, id: 'shipped' }, stale: false, fetch };
    expect(subMissionPool([source, shipped], source.entry.id)).toEqual([source]);
    expect(subMissionPool([source, shipped], 'shipped')).toEqual([shipped]);
  });
  it.each(['remove', 'replace'])('does not overwrite a concurrent %s after reconversion', async (action) => {
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const first = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert });
    const started = deferred();
    const release = deferred();
    const rebuilding = reconvertLocalMap(sourceOf(first).record.entryId, {
      store,
      view: CONVERSION_VIEW,
      convert: async (request) => {
        started.resolve();
        await release.promise;
        return convert(request);
      },
    });
    await started.promise;
    const replacement =
      action === 'remove'
        ? null
        : await installLocalMap(input('Nowsza'), { store, view: CONVERSION_VIEW, convert });
    if (action === 'remove') await store.remove(sourceOf(first).record.entryId);
    release.resolve();
    await expect(rebuilding).rejects.toMatchObject({ name: 'LocalSourceChangedError' });
    expect((await store.readSource(sourceOf(first).record.entryId))?.record ?? null).toEqual(
      replacement === null ? null : sourceOf(replacement).record,
    );
  });

  it.each(['sources', 'readSource'] as const)(
    'cancels a pending %s read before starting conversion',
    async (method) => {
      const store = createInstalledMapStore(memoryInstalledStorage().storage, { budget: null });
      const first = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert });
      const before = await store.list();
      const started = deferred();
      vi.spyOn(store, method).mockImplementation(() => {
        started.resolve();
        return new Promise<never>(() => {});
      });
      const converter = vi.fn(convert);
      const controller = new AbortController();
      const options = { store, view: CONVERSION_VIEW, convert: converter, signal: controller.signal };
      const importing =
        method === 'sources'
          ? installLocalMap(input(), options)
          : reconvertLocalMap(sourceOf(first).record.entryId, options);
      const cancelled = expect(importing).rejects.toMatchObject({ name: 'AbortError' });
      await started.promise;
      controller.abort();
      await cancelled;
      expect(converter).not.toHaveBeenCalled();
      expect(await store.list()).toEqual(before);
    },
  );

  it('lists healthy maps beside stale maps without opening their retained input', async () => {
    const backing = memoryInstalledStorage();
    const store = createInstalledMapStore(backing.storage, { budget: null });
    const first = await installLocalMap(input(), { store, view: CONVERSION_VIEW, convert });
    for (const map of first.maps)
      backing.records.set(map.record.mapId, { ...map.record, irVersion: IR_VERSION - 1 });
    const record = first.maps[0]?.record;
    if (record === undefined) throw new Error('Missing fixture');
    backing.records.set('healthy-local', {
      ...record,
      mapId: 'healthy-local',
      entryId: 'healthy-local',
      index: { ...record.index, id: 'healthy-local' },
    });
    const readSource = vi.spyOn(store, 'readSource').mockImplementation(() => new Promise(() => {}));
    const registry = createMapSourceRegistry({
      store: () => store,
      shipped: async () => [{ id: 'healthy', fingerprint: record.fingerprint, minimap: false }],
      running: { build: null, pack: null, irVersion: IR_VERSION },
    });
    const maps = await registry.sources();
    expect(maps.map((map) => [map.entry.id, map.stale])).toEqual([
      ['healthy', false],
      [first.maps[0]?.record.mapId, true],
      ['healthy-local', false],
    ]);
    expect(readSource).not.toHaveBeenCalled();
    expect((await registry.find('healthy'))?.stale).toBe(false);
    expect((await registry.find('healthy-local'))?.stale).toBe(false);
    readSource.mockRestore();
    await reconvertLocalMap(sourceOf(first).record.entryId, { store, view: CONVERSION_VIEW, convert });
    expect((await registry.find(first.maps[0]?.record.mapId ?? ''))?.stale).toBe(false);
  });
});
