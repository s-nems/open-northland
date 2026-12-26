import type { MapTraits } from '@open-northland/data';
import { type MapDocuments, MetaDocument, validateMap } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { copyAsEditorMap } from '../../src/io/copy.js';
import { saveMap } from '../../src/io/save.js';
import { type EditorDocument, openMapModel } from '../../src/model/index.js';
import { CONTENT_NAMES, editorDocument, MAP_ID, openedFixture, SUB_MAP } from '../fixtures/map.js';
import { SAVE_STAMP } from '../support/save-stamps.js';
import { filesOf, LOWERING } from './support.js';

const COPY_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const STAMP = { id: COPY_ID, made: SAVE_STAMP, pack: 'ab'.repeat(32) };

/** The fixture as a converter wrote it, a campaign mission without the fields only a made map has,
 *  with the editor's document of a map of `kind`. */
function convertedOriginal(kind: EditorDocument['kind']): MapDocuments & { readonly editor: EditorDocument } {
  const { map } = openedFixture();
  const { checkedAgainst: _pack, ...meta } = map.meta;
  return {
    ...map,
    meta: MetaDocument.parse({
      ...meta,
      identity: { revision: 1 },
      origin: { kind: 'original', folder: 'maps/dolina' },
      listing: { types: ['campaign'], campaignMission: { campaign: 1, mission: 2 }, music: 'cultureFranken' },
    }),
    editor: { ...editorDocument(), kind },
  };
}

describe('a copy as an editor map', () => {
  it('starts a new identity that names the map it copies, in every document, and no version', () => {
    const converted = convertedOriginal('scenario');
    const version = { label: '4.0', revision: 1 };
    const original = { ...converted, meta: { ...converted.meta, identity: { revision: 1, version } } };
    const copy = copyAsEditorMap(original, STAMP);

    expect(copy.meta.identity).toEqual({ revision: 1, created: SAVE_STAMP, saved: SAVE_STAMP });
    expect(copy.meta.origin).toEqual({ kind: 'editor', copyOf: { map: MAP_ID, revision: 1 } });
    expect(copy.editor).toEqual(original.editor);
    expect(copy.meta.checkedAgainst).toEqual({ pack: STAMP.pack });
    const scopes = [copy.main, ...copy.subMaps.values()];
    const headers = [copy.meta, ...scopes.flatMap((scope) => Object.values(scope))].map(
      (document) => document.header.map,
    );
    expect(new Set(headers)).toEqual(new Set([COPY_ID]));
    expect(copy.subMaps.get(SUB_MAP)?.script.header.subMap).toBe(SUB_MAP);
    // The lanes are the map's own, and the map it was made from is as it was.
    expect(copy.main.terrain.elevation).toBe(original.main.terrain.elevation);
    expect(original.meta.header.map).toBe(MAP_ID);
    expect(original.main.script.header.map).toBe(MAP_ID);
  });

  it("takes a converted original out of its campaign and into its kind's own lists", () => {
    expect(copyAsEditorMap(convertedOriginal('scenario'), STAMP).meta.listing).toEqual({
      types: ['userSinglePlayer'],
      music: 'cultureFranken',
    });
    expect(copyAsEditorMap(convertedOriginal('skirmish'), STAMP).meta.listing.types).toEqual([
      'userSinglePlayer',
      'userMultiplayer',
    ]);
    // A scenario is no multiplayer map, so it is not kept to multiplayer; a skirmish stays so.
    const multiplayerOnly = (kind: EditorDocument['kind']) => {
      const original = convertedOriginal(kind);
      const listing = { types: ['multiplayer' as const], multiplayerOnly: true as const };
      return copyAsEditorMap({ ...original, meta: { ...original.meta, listing } }, STAMP).meta.listing;
    };
    expect(multiplayerOnly('scenario')).toEqual({ types: ['userSinglePlayer'] });
    expect(multiplayerOnly('skirmish')).toEqual({
      types: ['userSinglePlayer', 'userMultiplayer'],
      multiplayerOnly: true,
    });
    const { map } = openedFixture();
    const listed = { ...map, meta: { ...map.meta, listing: { types: ['userMultiplayer' as const] } } };
    expect(copyAsEditorMap(listed, STAMP).meta.listing).toEqual({ types: ['userMultiplayer'] });
    // A map without the editor's document copies the one the editor reads off its documents.
    const { editor: _held, ...unheld } = convertedOriginal('skirmish');
    expect(copyAsEditorMap(unheld, STAMP).editor).toMatchObject({ kind: 'scenario' });
  });

  it('keeps the labels of the map it copies but not the year that map was made', () => {
    const map = convertedOriginal('skirmish');
    const labelled = (traits: MapTraits) =>
      copyAsEditorMap({ ...map, meta: { ...map.meta, listing: { ...map.meta.listing, traits } } }, STAMP).meta
        .listing.traits;
    expect(labelled({ style: 'coop', year: 2012 })).toEqual({ style: 'coop' });
    expect(labelled({ year: 2012 })).toBeUndefined();
  });

  it('saves as a map the format reads under the new id', async () => {
    const model = openMapModel(copyAsEditorMap(convertedOriginal('scenario'), STAMP));
    const save = await saveMap(model, [], null, {
      stamp: SAVE_STAMP,
      assetFile: () => undefined,
      content: LOWERING,
    });
    const read = validateMap(filesOf(save?.documents ?? new Map()), CONTENT_NAMES);
    expect(read.ok).toBe(true);
    expect(read.map?.meta.header.map).toBe(COPY_ID);
    expect(save?.index).toMatchObject({ id: COPY_ID, provenance: { kind: 'user', folder: COPY_ID } });
  });
});
