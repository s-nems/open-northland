import { IR_VERSION, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { foreignRoomFile, loadLobbyCompatibility } from '../src/lobby-identity.js';
import { scriptDocument } from './support/catalog-maps.js';
import { tinyTerrainDocument } from './support/world-maps.js';

const IR = parseContentSet({
  manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic' } },
  goods: [],
  jobs: [],
  buildings: [],
});
const MAP = tinyTerrainDocument();

function fetchFiles(files: Record<string, unknown>): typeof fetch {
  return async (input) => {
    const path = String(input);
    return Object.hasOwn(files, path)
      ? new Response(JSON.stringify(files[path]), { status: 200 })
      : new Response('', { status: 404 });
  };
}

function identity(extra: Record<string, unknown> = {}) {
  return loadLobbyCompatibility(
    'island',
    fetchFiles({ '/ir.json': IR, '/maps/island.terrain.json': MAP, ...extra }),
    'build-a',
  );
}

describe('lobby world identity', () => {
  it('detects edited map cells and scripts independently from content', async () => {
    const original = await identity();
    const changedMap = await identity({ '/maps/island.terrain.json': tinyTerrainDocument(1) });
    const changedScript = await identity({ '/maps/island.script.json': scriptDocument('island') });
    expect(changedMap.map).not.toBe(original.map);
    expect(changedScript.map).not.toBe(original.map);
    expect(changedMap.content).toBe(original.content);
  });

  it('reports the content alone for a room whose map is still to be drawn', async () => {
    const undrawn = await loadLobbyCompatibility(null, fetchFiles({ '/ir.json': IR }), 'build-a');
    expect(undrawn).toEqual({ ...(await identity()), map: null });
  });

  it('checks the names used by authored placement joins', async () => {
    const goods = [{ typeId: 1, id: 'water', name: 'water' }];
    const a = await identity({ '/ir.json': { ...IR, goods } });
    const b = await identity({ '/ir.json': { ...IR, goods: [{ ...goods[0], name: 'spring' }] } });
    expect(a.content).not.toBe(b.content);
  });

  it('reports absent maps and rejects malformed sidecars or missing content', async () => {
    const missing = await loadLobbyCompatibility('island', fetchFiles({ '/ir.json': IR }), 'test');
    expect(missing.map).toBeNull();
    await expect(identity({ '/maps/island.script.json': { players: 'invalid' } })).rejects.toThrow();
    await expect(loadLobbyCompatibility('island', fetchFiles({}), 'test')).rejects.toThrow(
      'Missing game content',
    );
    await expect(loadLobbyCompatibility('../private', fetchFiles({}), 'test')).rejects.toThrow(
      'Invalid lobby map',
    );
  });

  it('tells which file of a room this game holds in another version', async () => {
    const files = { '/ir.json': IR, '/maps/island.terrain.json': MAP };
    const foreign = async (held: Record<string, unknown>, rules: string | null = null) => {
      const fetch = fetchFiles(held);
      const map = { id: 'island', served: { fetch, editorDocument: false, rules } };
      return foreignRoomFile(await identity(), map, fetch);
    };
    const otherMap = { ...files, '/maps/island.terrain.json': tinyTerrainDocument(1) };
    expect(await foreign(files)).toBeNull();
    expect(await foreign(otherMap)).toBe('map');
    expect(await foreign({ ...files, '/ir.json': { ...IR, goods: [{ typeId: 1, id: 'water' }] } })).toBe(
      'content',
    );
    // A map listed under the room's own fingerprint is not read, and one that does not load is not judged.
    expect(await foreign(otherMap, (await identity()).map)).toBeNull();
    expect(await foreign({ '/ir.json': IR })).toBeNull();
  });
});
