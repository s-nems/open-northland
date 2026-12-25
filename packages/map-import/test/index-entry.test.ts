import { MapsIndex } from '@open-northland/data';
import { decodeTerrain } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { convertMapFolder } from '../src/convert.js';
import { MapImportError } from '../src/errors.js';
import { mapsIndexEntry, ownMapsIndexRow } from '../src/index-entry.js';
import { treeOf } from './support/folder.js';
import { CONVERSION_VIEW, mapDat, TABLES } from './support/maps.js';
import { testOpus } from './support/opus.js';

/** A multiplayer map of two seats at war: a named viking seat for a person, and a frank seat the
 *  lobby offers a person or the machine. */
const ARENA = {
  'map.dat': mapDat(),
  'player.inc':
    '[playerdata]\nplayer 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
    'player 1 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\ndiplomacy 0 1 3\n' +
    '[playermisc]\nnametribe 0 2\n' +
    '[multiplayer]\nplayeroption 1 #PLAYER_TYPE_HUMAN #PLAYER_TYPE_AI\nplayerfixcolors 1\n',
  'misc.inc': '[misc_maptype]\nmaptype 4\nmapmultiplayeronly\n',
  'text/pol/strings.ini': '[text]\nstring "Arena"\nstring "Dwóch na dwóch."\nstring "Ragnar"\n',
};
const OPTIONS = { tables: TABLES, opus: testOpus, provenance: 'mod', rootName: 'arena' } as const;
/** An asset id the meta names its menu picture by and a page its recording by. */
const ASSET = '0123456789abcdef';

describe('mapsIndexEntry', () => {
  it("lists a converted map off its documents, its seats as the game's lobby reads them", async () => {
    const { index } = await convertMapFolder(treeOf(ARENA), '', OPTIONS);
    const seat = { hidden: false, aiAllowed: true, hasComputerControl: true };
    expect(index).toEqual({
      id: 'arena',
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      provenance: { kind: 'mod', folder: 'arena' },
      name: { pol: 'Arena' },
      description: { pol: 'Dwóch na dwóch.' },
      minimap: false,
      players: [
        { player: 0, type: 'human', tribeId: 1, colorId: 0, name: { pol: 'Ragnar' } },
        { player: 1, type: 'ai', tribeId: 2, colorId: 1 },
      ].map((row, at) => ({ ...row, ...seat, claimable: true, noneAllowed: at === 0 })),
      relations: [{ a: 0, b: 1, stance: 'enemy' }],
      fixedColors: true,
      mapTypes: [4],
      multiplayerOnly: true,
    });
    expect(MapsIndex.parse([index])).toEqual([index]);
  });

  it('lists the menu picture, the narrated languages, the campaign place, the mode and the room defaults', async () => {
    const map = await convertMapFolder(treeOf(ARENA), '', OPTIONS);
    const { meta, texts, briefing } = map.documents;
    const mode = { of: 'arena_base', title: { pol: 'Ragnarok' }, description: { pol: 'Bogowie walczą.' } };
    const roomDefaults = { oreYield: 3 } as const;
    const listing = { ...meta.listing, campaignMission: { campaign: 2, mission: 5 }, mode, roomDefaults };
    const voiced = {
      id: 'pg1' as const,
      label: 'Strona 1',
      converted: {
        eng: [{ kind: 'voice' as const, asset: ASSET }],
        pol: [{ kind: 'voice' as const, asset: ASSET }],
      },
    };
    const picture = { id: ASSET, bytes: 1, width: 1, height: 1 };
    const rowOf = (type: 'image/png' | 'image/webp') =>
      mapsIndexEntry({
        provenance: { kind: 'mod', folder: 'arena' },
        terrain: decodeTerrain(map.terrainDocument),
        script: map.scriptDocument,
        documents: {
          texts,
          meta: { ...meta, picture: ASSET, assets: [{ ...picture, type }], listing },
          briefing: { ...briefing, pages: [voiced] },
        },
        subMaps: [],
        content: TABLES.lowering,
        minimap: true,
      });
    expect(rowOf('image/png').pictureType).toBeUndefined();
    const row = rowOf('image/webp');
    expect(row).toMatchObject({
      picture: ASSET,
      pictureType: 'image/webp',
      minimap: true,
      narration: ['pol', 'eng'],
      campaign: { campaignId: 2, missionId: 5 },
      mode: { of: 'arena_base', name: mode.title, detail: mode.description },
      roomDefaults,
    });
    expect(MapsIndex.parse([row])).toEqual([row]);
  });

  it("lists a player's map from a fingerprint its holder knows, and a draft the content cannot lower without seats", async () => {
    const map = await convertMapFolder(treeOf(ARENA), '', OPTIONS);
    const source = { script: map.scriptDocument, documents: map.documents, content: TABLES.lowering };
    const known = 'ab'.repeat(32);
    expect(ownMapsIndexRow(source, known)).toEqual({
      ...map.index,
      provenance: { kind: 'user', folder: 'arena' },
      fingerprint: known,
    });

    const draft = ownMapsIndexRow({ ...source, content: { ...CONVERSION_VIEW.joins, tribes: [] } }, known);
    expect(draft).toMatchObject({ id: 'arena', fingerprint: known, name: { pol: 'Arena' }, mapTypes: [4] });
    expect(draft.players).toBeUndefined();
    expect(draft.relations).toBeUndefined();
    expect(draft.fixedColors).toBeUndefined();
    expect(MapsIndex.parse([draft])).toEqual([draft]);

    // A language the game does not serve stays in the map and out of its row.
    const meta = { ...map.documents.meta, description: { pol: 'Opis', fra: 'Description' } };
    const foreign = ownMapsIndexRow({ ...source, documents: { ...map.documents, meta } }, known);
    expect(foreign.description).toEqual({ pol: 'Opis' });
    expect(MapsIndex.parse([foreign])).toEqual([foreign]);
  });

  it('lists custom peoples with their lobby icon resolved to a people or a map picture', async () => {
    const map = await convertMapFolder(treeOf(ARENA), '', OPTIONS);
    const { meta, texts, briefing } = map.documents;
    const row = mapsIndexEntry({
      provenance: { kind: 'mod', folder: 'arena' },
      terrain: decodeTerrain(map.terrainDocument),
      script: map.scriptDocument,
      documents: {
        texts,
        briefing,
        meta: {
          ...meta,
          assets: [{ id: ASSET, type: 'image/webp', bytes: 1, width: 1, height: 1 }],
          peoples: [
            {
              id: 'volk-1',
              typeId: 9001,
              name: 'Volk Eins',
              base: 'viking',
              icon: { kind: 'people', tribe: 'frank' },
              names: { kind: 'own', male: ['Aron'], female: ['Bera'] },
              settlerArt: { tribe: 'viking' },
              buildings: { allowed: [], looks: [] },
            },
            {
              id: 'volk-2',
              typeId: 9002,
              name: 'Volk Zwei',
              base: 'viking',
              icon: { kind: 'picture', asset: ASSET },
              names: { kind: 'own', male: ['Arne'], female: ['Aslaug'] },
              settlerArt: { tribe: 'viking' },
              buildings: { allowed: [], looks: [] },
            },
          ],
        },
      },
      subMaps: [],
      content: TABLES.lowering,
      minimap: false,
    });
    expect(row.peoples).toEqual([
      { typeId: 9001, name: 'Volk Eins', icon: { kind: 'tribe', typeId: 2 } },
      { typeId: 9002, name: 'Volk Zwei', icon: { kind: 'picture', asset: ASSET, type: 'image/webp' } },
    ]);
    expect(MapsIndex.parse([row])).toEqual([row]);
  });

  it('refuses a map whose script the content cannot lower, as the game would', async () => {
    const lowering = { ...CONVERSION_VIEW.joins, tribes: [] };
    const converting = convertMapFolder(treeOf(ARENA), '', { ...OPTIONS, tables: { ...TABLES, lowering } });
    await expect(converting).rejects.toThrow(MapImportError);
    await expect(converting).rejects.toMatchObject({ kind: 'decode-failed' });
  });
});
