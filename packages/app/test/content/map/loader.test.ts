import { encodeTerrain } from '@open-northland/data/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadMapBriefing,
  loadMapMeta,
  loadMapStrings,
  loadTerrainMap,
} from '../../../src/content/map/loader.js';
import { briefingDocument, metaDocument, stringsDocument } from '../../support/catalog-maps.js';
import { EMPTY_SNAPSHOT } from '../../support/snapshot.js';
import { decodedTerrain } from '../../support/world-maps.js';

/**
 * Unit tests for the app's map-loading seam: the fetched terrain document is decoded through the map
 * format, with graceful fallback on a bad id, a 404 or a malformed document, once `fetch` is injected.
 */

/** A minimal `Response`-shaped stub for the injected fetch (only the fields `loadTerrainMap` reads). */
function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('loadTerrainMap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches /maps/<id>.json and decodes its lanes', async () => {
    const terrain = decodedTerrain(2, 3, { elevation: Uint8Array.of(0, 1, 2, 3, 4, 5) });
    const fetchImpl = vi.fn(async () => jsonResponse(JSON.parse(JSON.stringify(encodeTerrain(terrain)))));

    const map = await loadTerrainMap('oasis_o_plenty', fetchImpl as unknown as typeof fetch);

    expect(fetchImpl).toHaveBeenCalledWith('/maps/oasis_o_plenty.json');
    expect(map).toEqual(terrain);
  });

  it('rejects an unsafe map id without fetching (no path traversal)', async () => {
    const fetchImpl = vi.fn();

    expect(await loadTerrainMap('../ir', fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(await loadTerrainMap('a/b', fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('falls back to null on a 404 (map absent / content/ not generated)', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(null, false, 404));

    expect(await loadTerrainMap('nope', fetchImpl as unknown as typeof fetch)).toBeNull();
  });

  it('falls back to null on a document the format refuses', async () => {
    // A lane longer than its grid, and a document of the old served shape: the loader swallows the
    // refusal into a null fallback so the entry degrades to the synthetic strip.
    const lanes = encodeTerrain(decodedTerrain(3, 3));
    const long = { ...lanes, width: 2 };
    for (const bad of [long, { width: 3, height: 3, typeIds: new Array(9).fill(1) }]) {
      const fetchImpl = vi.fn(async () => jsonResponse(bad));
      expect(await loadTerrainMap('truncated', fetchImpl as unknown as typeof fetch)).toBeNull();
    }
  });
});

describe('loadMapMeta and loadMapBriefing', () => {
  it('reads the meta document, and nothing from a 404, an unsafe id or another map`s document', async () => {
    const meta = metaDocument('wody_nilu', {
      title: { pol: 'Wody Nilu' },
      listing: { types: [], music: 18 },
    });
    const fetchImpl = vi.fn(async () => jsonResponse(meta));
    expect(await loadMapMeta('wody_nilu', fetchImpl as unknown as typeof fetch)).toEqual(meta);
    const missing = vi.fn(async () => jsonResponse(null, false, 404));
    expect(await loadMapMeta('wody_nilu', missing as unknown as typeof fetch)).toBeNull();
    expect(await loadMapMeta('../etc', fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(await loadMapMeta('inna_mapa', fetchImpl as unknown as typeof fetch)).toBeNull();
    const unknown = vi.fn(async () => jsonResponse({ ...meta, bogus: 1 }));
    expect(await loadMapMeta('wody_nilu', unknown as unknown as typeof fetch)).toBeNull();
  });

  it('validates the briefing document and degrades a malformed one to null', async () => {
    const good = briefingDocument('burza_piaskowa', [
      { id: 'pg500', label: 'BURZA', converted: { pol: [{ kind: 'text', style: 'title', text: 'BURZA' }] } },
    ]);
    const fetchImpl = vi.fn(async (_url: string) => jsonResponse(good));
    expect(await loadMapBriefing('burza_piaskowa', fetchImpl as unknown as typeof fetch)).toEqual(good);
    expect(fetchImpl.mock.calls[0]?.[0]).toContain('/maps/burza_piaskowa.briefing.json');
    const unlabelled = { ...good, pages: good.pages.map((page) => ({ ...page, label: '' })) };
    const malformed = vi.fn(async () => jsonResponse(unlabelled));
    expect(await loadMapBriefing('burza_piaskowa', malformed as unknown as typeof fetch)).toBeNull();
    const missing = vi.fn(async () => jsonResponse(null, false, 404));
    expect(await loadMapBriefing('burza_piaskowa', missing as unknown as typeof fetch)).toBeNull();
  });
});

describe('loadMapStrings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches /maps/<id>.strings.json and validates its texts', async () => {
    const strings = stringsDocument('cn_1', {
      t930: { pol: 'Drewno dla sąsiada', eng: 'Timber for the neighbour' },
    });
    const fetchImpl = vi.fn(async () => jsonResponse(strings));
    expect(await loadMapStrings('cn_1', fetchImpl as unknown as typeof fetch)).toEqual(strings);
    expect(fetchImpl).toHaveBeenCalledWith('/maps/cn_1.strings.json');
  });

  it('falls back to null on a 404, a malformed table, or an unsafe id', async () => {
    expect(
      await loadMapStrings(
        'cn_1',
        vi.fn(async () => jsonResponse(null, false, 404)) as unknown as typeof fetch,
      ),
    ).toBeNull();
    expect(
      await loadMapStrings(
        'cn_1',
        vi.fn(async () =>
          jsonResponse(stringsDocument('cn_1', { t1: { pol: '' } })),
        ) as unknown as typeof fetch,
      ),
    ).toBeNull();
    const fetchImpl = vi.fn();
    expect(await loadMapStrings('../ir', fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
