import { type AssetId, MAP_MUSIC_CODES, peopleTable } from '@open-northland/data';
import {
  assetOfSuffix,
  type DocumentTexts,
  decodeTerrain,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FORMAT_VERSION,
  type MapAssetFile,
  type MapContentNames,
  type MapDocumentKind,
  mapRulesFingerprint,
  SUB_MAP_CAMPAIGN_ID,
  type SubMapDocumentKind,
  validateMap,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type ConvertedMap, convertMapTree, renamedMap } from '../src/convert.js';
import { mapFiles } from '../src/files.js';
import { joinSubMaps, joinsSubMaps, type SubMapJoinRules } from '../src/sub-maps.js';
import { treeOf } from './support/folder.js';
import { loweredScript, plaintextMap, TABLES, under } from './support/maps.js';
import { testOpus } from './support/opus.js';

/** The campaign pair the cave's listing carries and the valley starts it by. */
const CAVE_PAIR = '0 91';
const CAVE_MUSIC = MAP_MUSIC_CODES.missionViking1;
/** The names a converted original is never checked against. */
const NO_NAMES: MapContentNames = {
  tribes: [],
  species: [],
  monsters: [],
  jobs: [],
  people: peopleTable({}),
  goods: [],
  vehicles: [],
  buildings: [],
  experienceTracks: [],
  palettes: [],
  buildingSets: [],
  buildingLooks: [],
  landscape: [],
  chests: [],
  patterns: [],
  transitions: [],
  materials: [],
  equipment: { goods: [], holders: [] },
  bodies: [],
  aliases: {},
};

/** A map whose one rule starts the sub-missions `pairs` name. */
function starting(name: string, ...pairs: string[]): Record<string, string | Uint8Array> {
  const results = pairs.map((pair) => `result "StartSubMission" ${pair}\n`).join('');
  return {
    ...plaintextMap(name),
    'mission.inc': `[MissionData]\ndebuginfo "Go"\ndescription -1\ngoal "PlayerDied" 1\n${results}`,
  };
}

/** A map only the pair `pair` reaches, listed as a campaign map. */
function reachedBy(
  name: string,
  pair: string,
  files = plaintextMap(name),
): Record<string, string | Uint8Array> {
  return {
    ...files,
    'misc.inc':
      `[misc_maptype]\nmaptype #CLEAN_MAP_TYPE_SINGLE_PLAYER_CAMPAIGN\nmapcampaignid ${pair}\n` +
      `[misc_music]\nmusictype ${CAVE_MUSIC}\n`,
  };
}

async function converted(folders: Record<string, Record<string, string | Uint8Array>>) {
  const files = Object.assign({}, ...Object.entries(folders).map(([folder, map]) => under(folder, map)));
  const { maps } = await convertMapTree(treeOf(files), { tables: TABLES, opus: testOpus, provenance: 'mod' });
  return maps;
}

const everyMap = (maps: readonly ConvertedMap[]): SubMapJoinRules => ({
  poolOf: () => maps,
  joinable: () => true,
  tables: TABLES,
});

async function joined(folders: Record<string, Record<string, string | Uint8Array>>) {
  const maps = await converted(folders);
  return joinSubMaps(maps, everyMap(maps));
}

/** The files `mapFiles` writes for `map`, as a store holds them. */
function storedFiles(map: ConvertedMap) {
  const documents: Partial<Record<MapDocumentKind, string>> = {};
  const subMaps = new Map<string, Partial<Record<SubMapDocumentKind, string>>>();
  const assets = new Map<string, MapAssetFile>();
  const kindOf = (suffix: string) =>
    (Object.entries(MAP_DOCUMENT_SUFFIXES) as [MapDocumentKind, string][]).find(
      ([, end]) => end === suffix,
    )?.[0];
  for (const [name, data] of mapFiles(map)) {
    const suffix = name.slice(map.id.length);
    const asset = assetOfSuffix(suffix);
    const sub = /^\.sub-(s\d+)(\..+)$/.exec(suffix);
    if (asset !== null && data instanceof Uint8Array) assets.set(asset.id, { type: asset.type, bytes: data });
    else if (sub?.[1] !== undefined && sub[2] !== undefined) {
      const kind = kindOf(sub[2]);
      if (kind === undefined || kind === 'meta') throw new Error(`no sub-map document ${name}`);
      subMaps.set(sub[1], { ...subMaps.get(sub[1]), [kind]: String(data) });
    } else {
      const kind = kindOf(suffix);
      if (kind !== undefined) documents[kind] = String(data);
    }
  }
  return {
    copy: 'whole' as const,
    documents: documents as DocumentTexts<MapDocumentKind>,
    subMaps,
    assets: assets as ReadonlyMap<AssetId, { type: 'image/png' | 'audio/ogg'; bytes: Uint8Array }>,
  };
}

describe('joinSubMaps', () => {
  it("joins the one map a start's pair names into the map that starts it", async () => {
    const apart = await converted({
      valley: starting('Dolina', CAVE_PAIR),
      cave: reachedBy('Jaskinia', CAVE_PAIR),
    });
    const { maps, joined: places } = joinSubMaps(apart, everyMap(apart));
    expect(maps.map((map) => map.id)).toEqual(['valley']);
    expect(places).toEqual(new Map([['cave', { mapId: 'valley', subMap: 's1' }]]));
    const [valley] = maps;
    if (valley === undefined) throw new Error('no joined map');
    expect(valley.documents.meta.subMaps).toEqual([
      { id: 's1', title: { pol: 'Jaskinia' }, description: { pol: 'Opis' }, music: 'missionViking1' },
    ]);
    const cave = valley.subMaps.get('s1');
    expect(cave?.scriptDocument.header).toEqual({
      document: 'script',
      format: MAP_FORMAT_VERSION,
      map: 'valley',
      subMap: 's1',
    });
    const [start] = loweredScript(valley).missions[0]?.results ?? [];
    expect(start).toEqual({ opcode: 'StartSubMission', campaignId: SUB_MAP_CAMPAIGN_ID, mapId: 1 });
    if (cave === undefined) throw new Error('no sub-map');
    expect(valley.index.fingerprint).toBe(
      mapRulesFingerprint({ terrain: decodeTerrain(valley.terrainDocument), script: valley.scriptDocument }, [
        { id: 's1', terrain: decodeTerrain(cave.terrainDocument), script: cave.scriptDocument },
      ]),
    );
    expect(valley.index.joined).toEqual({
      mainFingerprint: apart.find((map) => map.id === 'valley')?.index.fingerprint,
      subMaps: [{ id: 's1', mapId: 'cave', folder: 'cave' }],
    });
    expect(validateMap(storedFiles(valley), NO_NAMES)).toMatchObject({ ok: true });
    expect(validateMap(storedFiles(renamedMap(valley, 'kopia')), NO_NAMES)).toMatchObject({ ok: true });
  });

  it('joins by a pair past 32 bits that a capitalized key names, as catalogue maps write it', async () => {
    const pair = '0 150320251905';
    const cave = {
      ...reachedBy('Jaskinia', pair),
      'misc.inc': `[misc_maptype]\nmaptype 1\nMapCampaignId ${pair}\n`,
    };
    const { maps } = await joined({ valley: starting('Dolina', pair), cave });
    expect(maps.map((map) => [map.id, map.documents.meta.subMaps.length])).toEqual([['valley', 1]]);
  });

  it('numbers the sub-maps in the order the script first starts them', async () => {
    const { maps } = await joined({
      valley: starting('Dolina', '0 92', CAVE_PAIR, '0 92'),
      cave: reachedBy('Jaskinia', CAVE_PAIR),
      lake: reachedBy('Jezioro', '0 92'),
    });
    expect(maps[0]?.documents.meta.subMaps.map(({ id, title }) => [id, title.pol])).toEqual([
      ['s1', 'Jezioro'],
      ['s2', 'Jaskinia'],
    ]);
  });

  it('keeps a target separate when its pair is not its alone or the source lists it on its own', async () => {
    const separate = async (folders: Record<string, Record<string, string | Uint8Array>>) =>
      (await joined(folders)).maps.map((map) => [map.id, map.documents.meta.subMaps.length]);
    const valley = starting('Dolina', CAVE_PAIR);
    const cave = reachedBy('Jaskinia', CAVE_PAIR);
    expect(await separate({ valley, cave, twin: reachedBy('Bliźniak', CAVE_PAIR) })).toEqual([
      ['cave', 0],
      ['twin', 0],
      ['valley', 0],
    ]);
    expect(await separate({ valley, cave, hill: starting('Wzgórze', CAVE_PAIR) })).toEqual([
      ['cave', 0],
      ['hill', 0],
      ['valley', 0],
    ]);
    const onwards = reachedBy('Jaskinia', CAVE_PAIR, starting('Jaskinia', '0 93'));
    expect(await separate({ valley, cave: onwards, lake: reachedBy('Jezioro', '0 93') })).toEqual([
      ['cave', 1],
      ['valley', 0],
    ]);
    const listed = { ...cave, 'misc.inc': `[misc_maptype]\nmaptype 2\nmapcampaignid ${CAVE_PAIR}\n` };
    expect(await separate({ valley, cave: listed })).toEqual([
      ['cave', 0],
      ['valley', 0],
    ]);
    expect(
      await separate({
        valley: starting('Dolina', CAVE_PAIR),
        self: reachedBy('Sam', CAVE_PAIR, starting('Sam', CAVE_PAIR)),
      }),
    ).toEqual([
      ['self', 0],
      ['valley', 0],
    ]);
    const maps = await converted({ valley, cave });
    const refused = joinSubMaps(maps, { ...everyMap(maps), joinable: () => false });
    expect(refused.maps.map((map) => map.id)).toEqual(['cave', 'valley']);
  });

  it('tells which maps a join may change: a starter of a sub-mission, and a map only its pair reaches', async () => {
    const maps = await converted({
      valley: starting('Dolina', CAVE_PAIR),
      cave: reachedBy('Jaskinia', CAVE_PAIR),
      plain: plaintextMap('Równina'),
    });
    expect(maps.map((map) => [map.id, joinsSubMaps(map)])).toEqual([
      ['cave', true],
      ['plain', false],
      ['valley', true],
    ]);
  });

  it("keeps a target separate whose pages' assets would take the joined map past a map's caps", async () => {
    const maps = await converted({
      valley: starting('Dolina', CAVE_PAIR),
      cave: reachedBy('Jaskinia', CAVE_PAIR),
    });
    const PICTURE_BYTES = 2 * 1024 * 1024;
    const PICTURES = 13;
    const pictures = Array.from({ length: PICTURES }, (_, at) => ({
      id: at.toString(16).padStart(16, '0'),
      type: 'image/png' as const,
      bytes: PICTURE_BYTES,
      width: 1,
      height: 1,
    }));
    const heavy = maps.map((map): ConvertedMap => {
      if (map.id !== 'cave') return map;
      const page = {
        id: 'pg0' as const,
        label: 'Strona 0',
        layout: pictures.map((picture) => ({ kind: 'picture' as const, asset: picture.id })),
      };
      return {
        ...map,
        documents: {
          ...map.documents,
          meta: { ...map.documents.meta, assets: pictures },
          briefing: { ...map.documents.briefing, pages: [page] },
        },
        assets: new Map(
          pictures.map((picture) => [picture.id, { type: picture.type, bytes: new Uint8Array(1) }]),
        ),
      };
    });
    const warnings: string[] = [];
    const result = joinSubMaps(heavy, { ...everyMap(heavy), onWarning: (message) => warnings.push(message) });
    expect(result.maps.map((map) => map.id)).toEqual(['cave', 'valley']);
    expect(warnings).toEqual([expect.stringContaining('cave stays a separate map')]);
  });
});
