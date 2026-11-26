import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MapsIndex } from '@open-northland/data';
import { assetRefusals, assetSuffix, type MapAssetFile, MetaDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { boundedMapRecording } from '../../../src/content/map-source/recording.js';
import { contentDir, hasRealIr } from '../helpers.js';

/**
 * Every shipped map's pictures and recordings: its meta document lists them within the format's caps
 * (its schema refuses a file, a count or a total past them), each file is served as listed, as a
 * map's asset stage checks it at install, and every recording passes the install's length bound.
 */
describe.runIf(hasRealIr())('shipped map assets', () => {
  it('lists each map`s assets within the caps and serves each file as listed', () => {
    const maps = resolve(contentDir(), 'maps');
    const index = MapsIndex.parse(JSON.parse(readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8')));
    let recordings = 0;
    for (const { id } of index) {
      const meta = MetaDocument.parse(JSON.parse(readFileSync(resolve(maps, `${id}.meta.json`), 'utf8')));
      const files = new Map<string, MapAssetFile>(
        meta.assets.map((asset) => [
          asset.id,
          {
            type: asset.type,
            bytes: new Uint8Array(readFileSync(resolve(maps, `${id}${assetSuffix(asset)}`))),
          },
        ]),
      );
      expect(assetRefusals(meta.assets, files).listed, id).toEqual([]);
      for (const { type, bytes } of files.values()) {
        if (type !== 'audio/ogg') continue;
        expect(boundedMapRecording(bytes), id).toBe(true);
        recordings++;
      }
    }
    expect(recordings).toBeGreaterThan(0);
  });
});
