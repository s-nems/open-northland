import { verifyMapDocuments } from '@open-northland/content/transfer/index';
import { encodeTerrain } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { metaDocument } from '../../../../../content/test/support/catalog-maps.js';
import { decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import { announcedMapVersion, worldTitle } from '../../../../src/entries/main-menu/network/model.js';

describe('announcedMapVersion', () => {
  const meta = (version?: { label: string; revision: number }) => ({
    identity: { revision: 3, ...(version === undefined ? {} : { version }) },
  });

  it('leaves out a label the relay would refuse instead of failing the room', () => {
    expect(announcedMapVersion(meta({ label: '1.0\u0007', revision: 3 }))).toBeUndefined();
  });
});

describe('worldTitle', () => {
  it('names a map fetched for the room by its own files, and any other unlisted one readably by its id', () => {
    const terrain = JSON.parse(JSON.stringify(encodeTerrain(decodedTerrain(8, 8))));
    const meta = metaDocument('forest', { title: { eng: 'The Forest' } });
    const fetched = verifyMapDocuments('forest', terrain, null, { texts: null, briefing: null, meta });
    expect(worldTitle({ kind: 'map', mapId: 'forest' }, new Map(), fetched)).toBe('The Forest');
    expect(worldTitle({ kind: 'map', mapId: 'bogata_kotlina' }, new Map(), fetched)).toBe('Bogata Kotlina');
  });
});
