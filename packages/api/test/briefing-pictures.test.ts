import { rm } from 'node:fs/promises';
import { installCatalogEntry } from '@open-northland/content/map-source/install';
import { createInstalledMapStore } from '@open-northland/content/map-source/store';
import { CatalogEntry } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { assetSuffix, MAP_FORMAT_VERSION, MetaDocument } from '@open-northland/map-format';
import { expect, it } from 'vitest';
import { CATALOG_CONTENT_NAMES, memoryInstalledStorage } from '../../content/test/support/catalog-maps.js';
import { rampPalette } from '../../formats/test/fixtures/palette.js';
import { encodePcx } from '../../formats/test/fixtures/pcx.js';
import { startApiServer } from '../src/server.js';
import { DataStore } from '../src/store.js';
import {
  catalogEntry,
  FakeFiles,
  harness,
  plaintextMap,
  syncedOf,
  temporaryDir,
  under,
  zipOf,
} from './support/conversion-fixture.js';

/** Two silent samples of mono 8-bit PCM at 22050 Hz: a clip the conversion turns into a recording. */
const WAV = Uint8Array.from(
  'RIFF&\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x22\x56\0\0\0\0\0\0\x01\0\x08\0data\x02\0\0\0\x80\x80',
  (c) => c.charCodeAt(0),
);

it('converts, serves and installs briefing pictures and recordings for offline use, scoped to their map', async () => {
  const dir = await temporaryDir();
  const entryId = 'cn-briefing';
  const mapId = `${entryId}-island`;
  const files = new FakeFiles();
  files.serve(
    entryId,
    zipOf(
      under('Island', {
        ...plaintextMap('Island'),
        'mission.inc': '[MissionData]\ngoal "Time" 0\nresult "PlayCutscene" 500 1\n',
        'text/pol/briefings/briefings.txt': '[blockstart:500]\nOpis\n[blockend:500]\n',
        'text/pol/briefings/0500.hlt': '<onscreencallback:2000,1,0>\n<picture:$local$\\graphics\\map.pcx>',
        'sfx/pol/0001.wav': WAV,
        'text/pol/briefings/graphics/map.pcx': encodePcx({
          width: 3,
          height: 2,
          pixels: new Uint8Array(6).fill(4),
          palette: rampPalette(),
        }),
      }),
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
    const base = `${api}/v1/content/${IR_VERSION}/${MAP_FORMAT_VERSION}/maps/${mapId}`;
    const meta = MetaDocument.parse(await (await fetch(`${base}.meta.json`)).json());
    const picture = meta.assets.find((asset) => asset.type === 'image/png');
    const recording = meta.assets.find((asset) => asset.type === 'audio/ogg');
    if (picture === undefined || recording === undefined) throw new Error('missing assets');
    const suffix = assetSuffix(picture);
    const response = await fetch(base + suffix);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    const png = new Uint8Array(await response.arrayBuffer());
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const conditional = await fetch(base + suffix, {
      headers: { 'if-none-match': response.headers.get('etag') ?? '' },
    });
    expect(conditional.status).toBe(304);
    const head = await fetch(base + suffix, { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe(String(png.byteLength));
    expect((await head.arrayBuffer()).byteLength).toBe(0);
    expect(
      (await fetch(`${api}/v1/content/${IR_VERSION}/${MAP_FORMAT_VERSION}/maps/cn-other${suffix}`)).status,
    ).toBe(404);
    expect((await fetch(`${base}.asset-invalid.png`)).status).toBe(404);
    const voice = await fetch(base + assetSuffix(recording));
    expect(voice.headers.get('content-type')).toBe('audio/ogg');
    expect((await voice.arrayBuffer()).byteLength).toBe(recording.bytes);
    const memory = memoryInstalledStorage();
    const installed = createInstalledMapStore(memory.storage, { budget: null });
    const records = await installCatalogEntry(entry, { api, store: installed, names: CATALOG_CONTENT_NAMES });
    const record = records[0];
    if (record === undefined) throw new Error('missing installed record');
    expect(record.suffixes).toContain(suffix);
    expect(record.suffixes).toContain(assetSuffix(recording));
    // Reload the persisted store without consulting the API.
    const reloaded = createInstalledMapStore(memory.storage, { budget: null });
    const offline = await reloaded.fetchFor(record)(`/maps/${mapId}${suffix}`);
    expect(offline.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await offline.arrayBuffer())).toEqual(png);
    const offlineVoice = await reloaded.fetchFor(record)(`/maps/${mapId}${assetSuffix(recording)}`);
    expect(offlineVoice.headers.get('content-type')).toBe('audio/ogg');
  } finally {
    await server.close();
    await conversion.service.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
