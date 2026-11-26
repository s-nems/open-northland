import { type MapDocuments, MetaDocument, validateMap } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { copyAsEditorMap } from '../../src/io/copy.js';
import { saveMap } from '../../src/io/save.js';
import { openMapModel } from '../../src/model/index.js';
import { CONTENT_NAMES, MAP_ID, openedFixture, SUB_MAP } from '../fixtures/map.js';
import { filesOf, LOWERING } from './support.js';

const COPY_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const MADE = { release: '0.9.1', at: '2026-11-25T16:00:00Z' };
const STAMP = { id: COPY_ID, made: MADE, pack: 'ab'.repeat(32) };

/** The fixture as a converter wrote it: a campaign mission without the fields only a made map has. */
function convertedOriginal(kind: MetaDocument['kind']): MapDocuments {
  const { map } = openedFixture();
  const { checkedAgainst: _pack, ...meta } = map.meta;
  return {
    ...map,
    meta: MetaDocument.parse({
      ...meta,
      kind,
      identity: { id: MAP_ID, revision: 1 },
      origin: { kind: 'original', folder: 'maps/dolina' },
      listing: { types: ['campaign'], campaign: { campaign: 1, mission: 2 }, music: 3 },
    }),
  };
}

describe('a copy as an editor map', () => {
  it('starts a new identity that names the map it copies, in every document', () => {
    const original = convertedOriginal('scenario');
    const copy = copyAsEditorMap(original, STAMP);

    expect(copy.meta.identity).toEqual({ id: COPY_ID, revision: 1, created: MADE, saved: MADE });
    expect(copy.meta.origin).toEqual({ kind: 'editor', copyOf: MAP_ID });
    expect(copy.meta.checkedAgainst).toEqual({ pack: STAMP.pack });
    const scopes = [copy.main, ...copy.subMaps.values()];
    const headers = [copy.meta, ...scopes.flatMap((scope) => Object.values(scope))].map(
      (document) => document.header.map,
    );
    expect(new Set(headers)).toEqual(new Set([COPY_ID]));
    expect(copy.subMaps.get(SUB_MAP)?.script.header.subMap).toBe(SUB_MAP);
    // The lanes are the map's own, and the map it was made from is as it was.
    expect(copy.main.terrain.elevation).toBe(original.main.terrain.elevation);
    expect(original.meta.identity.id).toBe(MAP_ID);
    expect(original.main.script.header.map).toBe(MAP_ID);
  });

  it("takes a converted original out of its campaign and into its kind's own lists", () => {
    expect(copyAsEditorMap(convertedOriginal('scenario'), STAMP).meta.listing).toEqual({
      types: ['userSinglePlayer'],
      music: 3,
    });
    expect(copyAsEditorMap(convertedOriginal('skirmish'), STAMP).meta.listing.types).toEqual([
      'userMultiplayer',
      'userSinglePlayer',
    ]);
    const { map } = openedFixture();
    const listed = { ...map, meta: { ...map.meta, listing: { types: ['userMultiplayer' as const] } } };
    expect(copyAsEditorMap(listed, STAMP).meta.listing).toEqual({ types: ['userMultiplayer'] });
  });

  it('saves as a map the format reads under the new id', () => {
    const model = openMapModel(copyAsEditorMap(convertedOriginal('scenario'), STAMP));
    const save = saveMap(model, [], null, { stamp: MADE, assetFile: () => undefined, content: LOWERING });
    const read = validateMap(filesOf(save?.documents ?? new Map()), CONTENT_NAMES);
    expect(read.ok).toBe(true);
    expect(read.map?.meta.identity.id).toBe(COPY_ID);
    expect(save?.index).toMatchObject({ id: COPY_ID, provenance: { kind: 'user', folder: COPY_ID } });
  });
});
