import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { createInstalledMapStore, installCatalogEntry } from '@open-northland/content/map-source/index';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { describe, expect, it } from 'vitest';
import { memoryInstalledStorage } from '../../../../content/test/support/catalog-maps.js';
import { mockAnswer, mockCatalogue } from '../../support/mock-catalogue-api.js';
import { contentDir, hasRealIr, rawIrUnderTest } from '../helpers.js';

const API = 'http://mock';

describe.runIf(hasRealIr())('the mock catalogue over the content under test', () => {
  const catalogue = mockCatalogue({ irVersion: IR_VERSION, contentDir: contentDir() });
  const fetchImpl: typeof fetch = async (input) => {
    const { status, body, type } = mockAnswer(catalogue, 'GET', new URL(String(input)));
    return new Response(typeof body === 'string' ? body : new Uint8Array(body), {
      status,
      headers: { 'content-type': type },
    });
  };

  it('installs a copied map and a campaign as the game installs a catalogue entry', async () => {
    const names = mapContentNamesOf(rawIrUnderTest() as ContentIr);
    if (names === null) throw new Error('the content under test names nothing');
    const store = createInstalledMapStore(memoryInstalledStorage().storage, { budget: null });
    for (const id of ['cn-burza', 'cn-saga']) {
      const entry = catalogue.entries.find((item) => item.id === id);
      if (entry === undefined) throw new Error(`no entry ${id}`);
      const records = await installCatalogEntry(entry, { api: API, store, fetchImpl, names });
      expect(records.map((record) => record.entryId)).toEqual(
        entry.conversion?.verdict === 'ok' ? entry.conversion.maps.map(() => id) : [],
      );
    }
  });

  it('serves the thumbnail it announces', async () => {
    const entry = catalogue.entries.find((item) => item.thumbnail !== undefined);
    expect((await fetchImpl(`${API}${entry?.thumbnail}`)).status).toBe(200);
  });
});
