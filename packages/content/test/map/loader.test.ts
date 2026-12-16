import { encodeTerrain, MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadMapMeta,
  loadMapScript,
  loadMapTexts,
  loadScriptDocument,
  loadTerrainMap,
  lowerMapScript,
  MapScriptUnreadable,
} from '../../src/map/loader.js';
import { metaDocument, scriptDocument, textsDocument } from '../support/catalog-maps.js';
import { decodedTerrain } from '../support/world-maps.js';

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

    expect(fetchImpl).toHaveBeenCalledWith('/maps/oasis_o_plenty.terrain.json');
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
    // refusal into a null.
    const lanes = encodeTerrain(decodedTerrain(3, 3));
    const long = { ...lanes, width: 2 };
    for (const bad of [long, { width: 3, height: 3, typeIds: new Array(9).fill(1) }]) {
      const fetchImpl = vi.fn(async () => jsonResponse(bad));
      expect(await loadTerrainMap('truncated', fetchImpl as unknown as typeof fetch)).toBeNull();
    }
  });
});

describe('loadMapMeta', () => {
  it('reads the meta document, and nothing from a 404, an unsafe id or another map`s document', async () => {
    const meta = metaDocument('wody_nilu', {
      title: { pol: 'Wody Nilu' },
      listing: { types: [], music: 'missionArabs2' },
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
});

describe('loadMapTexts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches /maps/<id>.texts.json and validates its texts', async () => {
    const strings = textsDocument('cn_1', {
      t930: { pol: 'Drewno dla sąsiada', eng: 'Timber for the neighbour' },
    });
    const fetchImpl = vi.fn(async () => jsonResponse(strings));
    expect(await loadMapTexts('cn_1', fetchImpl as unknown as typeof fetch)).toEqual(strings);
    expect(fetchImpl).toHaveBeenCalledWith('/maps/cn_1.texts.json');
  });

  it('falls back to null on a 404, a malformed table, or an unsafe id', async () => {
    expect(
      await loadMapTexts(
        'cn_1',
        vi.fn(async () => jsonResponse(null, false, 404)) as unknown as typeof fetch,
      ),
    ).toBeNull();
    expect(
      await loadMapTexts(
        'cn_1',
        vi.fn(async () =>
          jsonResponse(textsDocument('cn_1', { t1: { pol: '' } })),
        ) as unknown as typeof fetch,
      ),
    ).toBeNull();
    const fetchImpl = vi.fn();
    expect(await loadMapTexts('../ir', fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('loadScriptDocument and lowerMapScript', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const served = (body: unknown, ok = true) =>
    vi.fn(async () => jsonResponse(body, ok, ok ? 200 : 404)) as unknown as typeof fetch;
  const IR = { tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' as const }] };

  it('reads the script document, and nothing from a 404', async () => {
    const document = scriptDocument('cn_1');
    expect(await loadScriptDocument('cn_1', served(document))).toEqual(document);
    expect(await loadScriptDocument('cn_1', served(null, false))).toBeNull();
  });

  it('says the script cannot be read for a file that is no script document of the map', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(loadScriptDocument('cn_1', served({ players: [] }))).rejects.toBeInstanceOf(
      MapScriptUnreadable,
    );
    await expect(loadScriptDocument('cn_1', served(scriptDocument('cn_2')))).rejects.toBeInstanceOf(
      MapScriptUnreadable,
    );
  });

  it('leaves a failed fetch its own failure, which says nothing of the script', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const failure = await loadScriptDocument('cn_1', offline).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(TypeError);
    expect(failure).not.toBeInstanceOf(MapScriptUnreadable);
  });

  it('lowers a document over the content, and says so where the content cannot', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seated = (tribe: string) =>
      scriptDocument('cn_1', { seats: [{ seat: 0, control: 'human', tribe, color: 'blue' }] });
    expect(lowerMapScript(seated('viking'), IR, { mainScript: null }).script.players).toEqual([
      { player: 0, type: 'human', tribeId: 1, colorId: 0 },
    ]);
    expect(() => lowerMapScript(seated('goths'), IR, { mainScript: null })).toThrow(MapScriptUnreadable);
  });

  it('plays a room map as multiplayer only where its listing says so, or where no meta lists it', () => {
    const script = scriptDocument('cn_1');
    const multiplayer = (meta: ReturnType<typeof metaDocument> | null) =>
      lowerMapScript(script, IR, { meta, room: true, mainScript: null }).script.multiplayer !== undefined;
    expect(multiplayer(metaDocument('cn_1', { listing: { types: ['multiplayer'] } }))).toBe(true);
    expect(multiplayer(metaDocument('cn_1', { listing: { types: ['singlePlayer'] } }))).toBe(false);
    expect(multiplayer(null)).toBe(true);
  });
});

describe('a sub-map of a map', () => {
  it("reads the sub-map's documents by their suffix, beside the map's meta, and none placed elsewhere", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const header = (document: string) => ({
      document,
      format: MAP_FORMAT_VERSION,
      map: 'cn_0',
      subMap: 's1',
    });
    const sub = {
      script: { ...scriptDocument('cn_0'), header: header('script') },
      texts: { ...textsDocument('cn_0', { t1: { pol: 'Jaskinia' } }), header: header('texts') },
    };
    const files: Record<string, unknown> = {
      '/maps/cn_0.meta.json': metaDocument('cn_0', { subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }),
      '/maps/cn_0.sub-s1.script.json': sub.script,
      '/maps/cn_0.sub-s1.texts.json': sub.texts,
      '/maps/cn_0.sub-s1.terrain.json': JSON.parse(JSON.stringify(encodeTerrain(decodedTerrain(4, 4)))),
    };
    const fetched = vi.fn(async (path: string) =>
      path in files ? jsonResponse(files[path]) : jsonResponse(null, false, 404),
    ) as unknown as typeof fetch;
    expect((await loadTerrainMap('cn_0', fetched, 's1'))?.width).toBe(4);
    expect(await loadMapTexts('cn_0', fetched, 's1')).toEqual(sub.texts);
    expect(await loadMapScript('cn_0', {}, fetched, 's1')).toMatchObject({ script: { players: [] } });
    expect(await loadMapTexts('cn_0', fetched, 's2')).toBeNull();
    files['/maps/cn_0.sub-s2.texts.json'] = sub.texts;
    expect(await loadMapTexts('cn_0', fetched, 's2')).toBeNull();
    files['/maps/cn_0.sub-s2.script.json'] = sub.script;
    await expect(loadScriptDocument('cn_0', fetched, 's2')).rejects.toBeInstanceOf(MapScriptUnreadable);
  });
});
