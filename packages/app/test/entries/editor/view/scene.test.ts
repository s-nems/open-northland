import { encodeTerrain } from '@open-northland/data/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMapDocuments } from '../../../../src/entries/editor/view/scene.js';
import { scriptDocument } from '../../../support/catalog-maps.js';
import { decodedTerrain } from '../../../support/world-maps.js';

const served = vi.hoisted(() => ({ script: (): Promise<Response> => Promise.reject(new Error('unset')) }));

vi.mock('../../../../src/content/map-source/index.js', () => ({
  mapFetch: async () => (path: string) =>
    path.endsWith('.script.json')
      ? served.script()
      : Promise.resolve(Response.json(JSON.parse(JSON.stringify(encodeTerrain(decodedTerrain(8, 8)))))),
}));

describe('loadMapDocuments', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens a map with its script document', async () => {
    served.script = async () => Response.json(scriptDocument('island'));
    const documents = await loadMapDocuments('island');
    expect(documents?.terrain.width).toBe(8);
    expect(documents?.script?.header.map).toBe('island');
  });

  it('opens a map without its script when the script was not fetched or cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    served.script = () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await loadMapDocuments('island')).toMatchObject({ script: null });
    served.script = async () => Response.json({ players: [] });
    expect(await loadMapDocuments('island')).toMatchObject({ script: null });
  });
});
