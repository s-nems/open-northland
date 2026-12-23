import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTerrainDocument } from '@open-northland/content/map/ground';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { saveDocuments } from '@open-northland/editor/io';
import { type DocumentRef, openMapModel } from '@open-northland/editor/model';
import { MapConversionView, mapConversionViewPath } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { contentDir, conversionViewUnderTest, hasRealIr, mapsDir, servedStem } from '../helpers.js';
import { realMapPath } from '../real-map-world.js';
import { servedScript, servedTextDocuments } from './served-documents.js';

/** The terrain documents the content serves, each with its map's other documents. The format's own checks
 *  run over every map in `map-start-check.test.ts`. */

const DOCUMENTS: readonly DocumentRef[] = [
  { subMap: null, document: 'meta' },
  ...(['terrain', 'script', 'texts', 'briefing'] as const).map((document) => ({ subMap: null, document })),
];
const SAVED = { release: '0.9.0', at: '2026-01-01T00:00:00Z' };

/** The smallest map, one with tinted ground and many rules, and a sub-map. */
const SAMPLE_STEMS: readonly string[] = [
  'demo_mainmenu_10',
  'mroczny_swiat',
  servedStem('saga-campaign_04_05', 's1'),
];

describe.runIf(hasRealIr() && existsSync(mapsDir()))('terrain documents of the content maps', () => {
  it('were lifted with the conversion view the content serves beside its IR', () => {
    const served = readFileSync(resolve(contentDir(), mapConversionViewPath(IR_VERSION)), 'utf8');
    expect(MapConversionView.parse(JSON.parse(served))).toEqual(conversionViewUnderTest());
  });

  it.each(SAMPLE_STEMS.filter((stem) => existsSync(realMapPath(stem))))(
    '%s opens in the editor and saves with nothing written',
    (stem) => {
      const text = readFileSync(realMapPath(stem), 'utf8');
      const { files, meta, texts, briefing } = servedTextDocuments(stem);
      const script = servedScript(stem);
      const main = {
        terrain: decodeTerrainDocument(JSON.parse(text)),
        script: script.document,
        texts,
        briefing,
      };
      const model = openMapModel({ meta, main, subMaps: new Map() });
      const documents = { ...files, terrain: text, script: script.text };
      const save = saveDocuments(model, DOCUMENTS, { documents, subMaps: new Map() }, SAVED);
      expect(save.writes.map((write) => write.document)).toEqual([]);
    },
  );
});
