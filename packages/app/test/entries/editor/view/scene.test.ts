import { MAP_DOCUMENT_SUFFIXES, type MapDocumentKind } from '@open-northland/data/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CONTENT_NAMES,
  HEIGHT,
  MAP_ID,
  storedFiles,
  WIDTH,
} from '../../../../../editor/test/fixtures/map.js';
import { loadMapModel } from '../../../../src/entries/editor/view/scene.js';

/** The text each document of the served map answers with; an absent one is a 404. */
const served = vi.hoisted(() => ({ documents: {} as Partial<Record<string, string>> }));

vi.mock('../../../../src/content/map-source/index.js', async (original) => ({
  ...(await original<typeof import('../../../../src/content/map-source/index.js')>()),
  mapFetch: async () => async (path: string) => {
    const kind = (Object.keys(MAP_DOCUMENT_SUFFIXES) as MapDocumentKind[]).find(
      (candidate) => path === `/maps/${MAP_ID}${MAP_DOCUMENT_SUFFIXES[candidate]}`,
    );
    const text = kind === undefined ? undefined : served.documents[kind];
    return text === undefined ? new Response(null, { status: 404 }) : new Response(text);
  },
}));

/** The fixture's main map as a store serves it. */
function mainMap(): Record<MapDocumentKind, string> {
  const { documents } = storedFiles();
  const meta = JSON.parse(documents.meta ?? '{}') as { subMaps: unknown[] };
  return { ...documents, meta: JSON.stringify({ ...meta, subMaps: [] }) } as Record<MapDocumentKind, string>;
}

describe('loadMapModel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens the served documents of a map as its model', async () => {
    served.documents = mainMap();
    const model = await loadMapModel(MAP_ID, CONTENT_NAMES);
    expect(model?.main.terrain).toMatchObject({ width: WIDTH, height: HEIGHT });
    expect(model?.main.script.header.map).toBe(MAP_ID);
    expect(model?.meta.header.document).toBe('meta');
  });

  it('opens no model of a map that is not there', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    served.documents = {};
    expect(await loadMapModel(MAP_ID, CONTENT_NAMES)).toBeNull();
  });

  it('refuses a terrain that names more cells than its lanes hold, and does not throw', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const documents = mainMap();
    const terrain = JSON.parse(documents.terrain) as Record<string, unknown>;
    served.documents = { ...documents, terrain: JSON.stringify({ ...terrain, width: 1000, height: 1000 }) };
    expect(await loadMapModel(MAP_ID, CONTENT_NAMES)).toBeNull();
    served.documents = { ...documents, terrain: '{"width": 1e9' };
    expect(await loadMapModel(MAP_ID, CONTENT_NAMES)).toBeNull();
  });
});
