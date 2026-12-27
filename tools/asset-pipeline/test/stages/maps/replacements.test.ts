import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MapsIndex } from '@open-northland/data';
import {
  assetSuffix,
  type MapContentNames,
  type MapFileSuffix,
  MetaDocument,
  storedMapOf,
  validateMap,
} from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COMMITTED_MAP_ID,
  COMMITTED_MAP_NAMES,
  committedMap,
} from '../../../../../packages/map-format/test/support/committed-map.js';
import { CORPUS_GROUNDS, CORPUS_ROWS } from '../../../../../packages/map-format/test/support/lowered.js';
import { TABLES } from '../../../../../packages/map-import/test/support/maps.js';
import { DATA_MAP_REPLACEMENTS_DIR } from '../../../src/roots.js';
import {
  assertReplacedOriginalsUncorrected,
  type MapReplacement,
  readMapReplacements,
  replaceShippedMaps,
} from '../../../src/stages/maps/index.js';
import { placedMeta } from '../../../src/stages/maps/replacements.js';
import { writeShippedMaps } from '../../../src/stages/sub-maps.js';
import { makeTempDir, type TempDir } from '../../support/game-tree.js';

/** The shipped map the copies replace. */
const MAP_ID = 'fjord_raid';
/** Its place in its campaign. */
const CAMPAIGN_PLACE = { campaign: 100, mission: 5 };
const PACK_NAMES: MapContentNames = { ...COMMITTED_MAP_NAMES, equipment: null, bodies: null };
const META: MapFileSuffix = '.meta.json';
const SCRIPT: MapFileSuffix = '.script.json';

let tmp: TempDir;
let base: string;
let out: string;

beforeEach(async () => {
  tmp = await makeTempDir('map-replacements');
  base = join(tmp.path, 'base');
  out = join(tmp.path, 'out');
  await mkdir(join(base, DATA_MAP_REPLACEMENTS_DIR), { recursive: true });
});

afterEach(() => tmp.cleanup());

/** The committed map's meta document, as it is stored. */
function committedMeta(): MetaDocument {
  return MetaDocument.parse(JSON.parse(committedMap().files.documents.meta ?? 'null'));
}

/** The meta document of the shipped map `fjord_raid`: a converted original, listed in a campaign alone. */
function originalMeta(): MetaDocument {
  const meta = committedMeta();
  const { created: _created, saved: _saved, version: _version, ...identity } = meta.identity;
  const { checkedAgainst: _checked, author: _author, ...kept } = meta;
  return {
    ...kept,
    header: { ...meta.header, map: MAP_ID },
    identity: { ...identity, revision: 1 },
    title: { pol: 'Najazd na fiord', eng: 'Fjord Raid' },
    origin: { kind: 'original', folder: `maps/community/${MAP_ID}` },
    listing: { types: ['campaign'], campaignMission: CAMPAIGN_PLACE },
  };
}

/** Puts the committed map, an editor copy of `copyOf` with its own title, into the pack as the fixed
 *  copy of map `replaces`. */
async function packCopy(replaces: string, copyOf: string | undefined, lobby = false): Promise<void> {
  const { texts, assets } = committedMap();
  const files = new Map<MapFileSuffix, Uint8Array>(assets);
  const encoder = new TextEncoder();
  for (const [suffix, text] of texts) {
    if (suffix === SCRIPT && !lobby) {
      // A copy for one player: without a lobby the campaign's single-player place takes it.
      const { lobby: _lobby, ...script } = JSON.parse(text);
      files.set(suffix, encoder.encode(JSON.stringify(script)));
      continue;
    }
    if (suffix !== META) {
      files.set(suffix, encoder.encode(text));
      continue;
    }
    const meta = committedMeta();
    const { copyOf: _copyOf, ...origin } = meta.origin;
    const copied = {
      ...meta,
      title: { pol: 'Najazd na fiord (kopia)' },
      origin: copyOf === undefined ? origin : { ...origin, copyOf: { map: copyOf, revision: 1 } },
    };
    files.set(suffix, encoder.encode(JSON.stringify(copied)));
  }
  await writeFile(join(base, DATA_MAP_REPLACEMENTS_DIR, `${replaces}.zip`), mapZip(COMMITTED_MAP_ID, files));
}

function readPack(): Promise<MapReplacement[]> {
  return readMapReplacements(
    { data: base },
    { names: PACK_NAMES, lowering: CORPUS_ROWS, grounds: CORPUS_GROUNDS },
  );
}

/** What the original's conversion joined into it, which its row lists. */
const JOINED = {
  mainFingerprint: 'a'.repeat(64),
  subMaps: [{ id: 's1' as const, mapId: `${MAP_ID}_cave`, folder: `maps/community/${MAP_ID}_cave` }],
};

/** A shipped map `id` that only its meta document and row describe, as the replacement reads it. */
function shippedStandIn(id: string) {
  const meta = { ...originalMeta(), header: { ...originalMeta().header, map: id } };
  return { id, documents: { meta }, index: { joined: JOINED } };
}

describe('placedMeta', () => {
  it("keeps the original's identity, title and place, and takes the rest from the copy", () => {
    const copy = { ...committedMeta(), title: { pol: 'Kopia' } };
    const original = originalMeta();
    const placed = placedMeta(copy, original);
    expect(MetaDocument.safeParse(placed).success).toBe(true);
    expect(placed).toMatchObject({
      header: original.header,
      identity: original.identity,
      title: original.title,
      origin: original.origin,
      description: copy.description,
      picture: copy.picture,
      subMaps: copy.subMaps,
      listing: {
        types: ['campaign'],
        campaignMission: CAMPAIGN_PLACE,
        music: copy.listing.music,
        roomDefaults: copy.listing.roomDefaults,
      },
    });
    expect(placed).not.toHaveProperty('author');
    expect(placed).not.toHaveProperty('checkedAgainst');
    expect(placed.listing).not.toHaveProperty('multiplayerOnly');
    expect(placed.listing).not.toHaveProperty('mode');
    expect(placed.listing).not.toHaveProperty('traits');
  });
});

describe('map replacements', () => {
  it('serves a fixed copy under the id and in the campaign place of the map it replaces', async () => {
    await packCopy(MAP_ID, MAP_ID);
    const replacements = await readPack();
    expect(replacements.map((replacement) => replacement.source)).toEqual([
      `${DATA_MAP_REPLACEMENTS_DIR}/${MAP_ID}.zip`,
    ]);
    const original = originalMeta();
    const [map, ...others] = replaceShippedMaps([shippedStandIn(MAP_ID)], new Set(), replacements);
    expect(others).toEqual([]);
    if (map === undefined || !('terrainDocument' in map)) throw new Error('no map served');
    expect(MapsIndex.parse([map.index])).toEqual([map.index]);
    expect(map.index).toMatchObject({
      id: MAP_ID,
      provenance: { kind: 'mod', folder: `${DATA_MAP_REPLACEMENTS_DIR}/${MAP_ID}.zip` },
      campaign: { campaignId: CAMPAIGN_PLACE.campaign, missionId: CAMPAIGN_PLACE.mission },
      name: original.title,
      joined: JOINED,
    });

    // What the game reads back is the copy under the map's id, in the map's place.
    await writeShippedMaps(out, [], [], [map], TABLES);
    const names = await readdir(join(out, 'maps'));
    const texts = new Map<MapFileSuffix, string>();
    for (const name of names.filter((each) => each.endsWith('.json')))
      texts.set(name.slice(MAP_ID.length) as MapFileSuffix, await readFile(join(out, 'maps', name), 'utf8'));
    const stored = committedMeta();
    const assets = new Map(
      await Promise.all(
        stored.assets.map(async ({ id, type }) => {
          const bytes = await readFile(join(out, 'maps', `${MAP_ID}${assetSuffix({ id, type })}`));
          return [id, { type, bytes: new Uint8Array(bytes) }] as const;
        }),
      ),
    );
    const served = validateMap({ copy: 'whole', ...storedMapOf(texts), assets }, COMMITTED_MAP_NAMES);
    expect(served.ok).toBe(true);
    expect(served.map?.meta).toMatchObject({ header: { map: MAP_ID }, title: original.title });
    expect(served.map?.main.script.header.map).toBe(MAP_ID);
    expect([...(served.map?.subMaps.values() ?? [])].map((scope) => scope.terrain.header.map)).toEqual([
      MAP_ID,
    ]);
  });

  it('refuses a copy the game would refuse in the place of the map it replaces', async () => {
    await packCopy(MAP_ID, MAP_ID, true);
    const replacements = await readPack();
    expect(() => replaceShippedMaps([shippedStandIn(MAP_ID)], new Set(), replacements)).toThrow(
      new RegExp(
        `${MAP_ID}\\.zip: map ${MAP_ID} is refused at the \\w+ stage: fit\\.lobbyOffMultiplayer.* in its place`,
      ),
    );
  });

  it('refuses a zip that is no copy of the map its file names', async () => {
    await packCopy(MAP_ID, 'other_map');
    await packCopy('lone', undefined);
    const failure = readPack();
    await expect(failure).rejects.toThrow(
      `${MAP_ID}.zip: map ${COMMITTED_MAP_ID} is no copy of map ${MAP_ID}: its origin names other_map`,
    );
    await expect(failure).rejects.toThrow(
      `lone.zip: map ${COMMITTED_MAP_ID} is no copy of map lone: its origin names no map it copies`,
    );
  });

  it('refuses a copy of a map the pack does not ship as a map of its own', async () => {
    await packCopy('joined_cave', 'joined_cave');
    await packCopy('gone', 'gone');
    const replacements = await readPack();
    expect(() =>
      replaceShippedMaps([shippedStandIn(MAP_ID)], new Set(['joined_cave']), replacements),
    ).toThrow(
      /gone\.zip: replaces map gone, which the pack does not ship\n.*joined_cave\.zip: replaces map joined_cave, which ships joined into another map as a sub-map/,
    );
  });
});

describe('assertReplacedOriginalsUncorrected', () => {
  const replaced = [{ replaces: MAP_ID }];
  const title = { pol: 'Najazd na fiord' };
  const converted = [
    { id: MAP_ID, folder: 'maps/community/Fjord_Raid', documents: { meta: { title } } },
    { id: `${MAP_ID}_sub`, folder: 'maps/community/fjord_raid_sub', documents: { meta: { title } } },
    { id: 'other', folder: 'maps/community/other', documents: { meta: { title } } },
  ];
  const briefing = (folder: string, lang: string) => `${folder}/text/${lang}/briefings/briefings.txt`;
  const titleFix = { scope: MAP_ID, lang: 'pol', id: 99, to: title.pol };

  it("names each fix of a replaced map's text and terrain, its joined sub-maps' included", () => {
    const joined = new Map([[`${MAP_ID}_sub`, { mapId: MAP_ID }]]);
    expect(() =>
      assertReplacedOriginalsUncorrected(replaced, converted, joined, {
        corrections: [
          { id: 'raid-pol', file: briefing('maps/community/fjord_raid', 'pol') },
          { id: 'raid-sub-eng', file: briefing('maps/community/fjord_raid_sub', 'eng') },
          { id: 'raid-mine', file: 'maps/community/fjord_raid/map.dat', format: 'mapdat' },
          { id: 'raid-script', file: 'maps/community/fjord_raid/map.cif', format: 'cif' },
          { id: 'other-pol', file: briefing('maps/community/other', 'pol') },
        ],
        mapStrings: [
          titleFix,
          { scope: MAP_ID, lang: 'pol', id: 0, to: 'Spal fiord!' },
          { ...titleFix, scope: 'other', id: 0, to: 'x' },
        ],
      }),
    ).toThrow(
      /delete them: correction raid-pol, correction raid-sub-eng, correction raid-mine, map string correction fjord_raid pol 0$/,
    );
  });

  it('passes the title fixes of a replaced map and the fixes of maps that ship as converted', () => {
    expect(() =>
      assertReplacedOriginalsUncorrected(replaced, converted, new Map(), {
        corrections: [{ id: 'raid-sub-eng', file: briefing('maps/community/fjord_raid_sub', 'eng') }],
        mapStrings: [titleFix],
      }),
    ).not.toThrow();
  });
});
