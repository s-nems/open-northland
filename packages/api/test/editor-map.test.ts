import { rm } from 'node:fs/promises';
import { installCatalogEntry } from '@open-northland/content/map-source/install';
import { createInstalledMapStore } from '@open-northland/content/map-source/store';
import { CatalogEntry } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { EDITOR_DOCUMENT_SUFFIX } from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { expect, it } from 'vitest';
import { memoryInstalledStorage } from '../../content/test/support/catalog-maps.js';
import { COMMITTED_MAP_NAMES, committedMap } from '../../map-format/test/support/committed-map.js';
import { startApiServer } from '../src/server.js';
import { DataStore } from '../src/store.js';
import { catalogEntry, FakeFiles, harness, syncedOf, temporaryDir } from './support/conversion-fixture.js';

it('converts, serves and installs a map the editor saved, its sub-maps and assets with it', async () => {
  const dir = await temporaryDir();
  const entryId = 'cn-editor';
  const map = committedMap();
  const mapId = `${entryId}-${map.mapId}`;
  const encoder = new TextEncoder();
  const files = new FakeFiles();
  files.serve(
    entryId,
    mapZip(
      map.mapId,
      new Map([
        ...[...map.texts].map(([suffix, text]) => [suffix, encoder.encode(text)] as const),
        ...map.assets,
      ]),
    ),
  );
  const conversion = await harness(dir, files, { irVersion: IR_VERSION });
  const store = new DataStore(dir);
  await store.init();
  const server = await startApiServer({ port: 0, host: '127.0.0.1', store, content: conversion.service });
  const api = `http://127.0.0.1:${server.port}`;
  try {
    conversion.service.setCatalog(syncedOf([catalogEntry(entryId)]));
    await conversion.service.idle();
    const snapshot = conversion.published.at(-1);
    if (snapshot === undefined) throw new Error('missing catalogue');
    server.publish(snapshot);
    const entry = CatalogEntry.parse(await (await fetch(`${api}/v1/maps/${entryId}`)).json());

    const memory = memoryInstalledStorage();
    const installed = createInstalledMapStore(memory.storage, { budget: null });
    const records = await installCatalogEntry(entry, {
      api,
      store: installed,
      names: COMMITTED_MAP_NAMES,
    });

    expect(records.map((record) => [record.mapId, record.source, record.index.provenance])).toEqual([
      [mapId, 'original', { kind: 'catalog', folder: map.mapId }],
    ]);
    const record = records[0];
    const converted = entry.conversion?.verdict === 'ok' ? entry.conversion.maps[0] : undefined;
    if (record === undefined || converted === undefined) throw new Error('missing installed record');
    expect(converted.index.provenance).toEqual({ kind: 'catalog', folder: map.mapId });
    // The catalogue serves the map, not the editor's own state of it.
    const served = [...map.texts.keys(), ...map.assets.keys()].filter(
      (suffix) => suffix !== EDITOR_DOCUMENT_SUFFIX,
    );
    expect(served.some((suffix) => suffix.startsWith('.sub-'))).toBe(true);
    expect(map.assets.size).toBeGreaterThan(0);
    expect([...record.suffixes].sort()).toEqual(served.sort());
  } finally {
    await server.close();
    await conversion.service.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
