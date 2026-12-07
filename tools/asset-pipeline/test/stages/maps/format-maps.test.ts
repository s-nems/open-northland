import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MapsIndex } from '@open-northland/data';
import {
  assetSuffix,
  type MapContentNames,
  type MapFileSuffix,
  MetaDocument,
  storedMapOf,
  subMapDocumentSuffix,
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
import { DATA_FORMAT_MAPS_DIR } from '../../../src/roots.js';
import { assertFormatMapIdsFree, type FormatMap, readFormatMaps } from '../../../src/stages/maps/index.js';
import { writeShippedMaps } from '../../../src/stages/sub-maps.js';
import { makeTempDir, type TempDir } from '../../support/game-tree.js';

/** The slug the committed map ships under. */
const MAP_ID = 'fjord_raid';
/** What the stand-in synthesizer draws every minimap as. */
const MINIMAP = Uint8Array.of(1, 2, 3);
/** The committed pack's names as the pipeline holds them: without the game's people rules. */
const PACK_NAMES: MapContentNames = { ...COMMITTED_MAP_NAMES, equipment: null, bodies: null };

let tmp: TempDir;
let base: string;
let out: string;

beforeEach(async () => {
  tmp = await makeTempDir('format-maps');
  base = join(tmp.path, 'base');
  out = join(tmp.path, 'out');
  await mkdir(join(base, DATA_FORMAT_MAPS_DIR), { recursive: true });
});

afterEach(() => tmp.cleanup());

/** The committed map's files under the id `mapId`, its documents' headers naming it, each edited by
 *  `edit` from its suffix and text. */
function committedFiles(
  mapId: string,
  edit: (suffix: MapFileSuffix, text: string) => string = (_suffix, text) => text,
): Map<MapFileSuffix, Uint8Array> {
  const { texts, assets } = committedMap();
  const files = new Map<MapFileSuffix, Uint8Array>(assets);
  const encoder = new TextEncoder();
  for (const [suffix, text] of texts) {
    const document: { header: { map: string } } = JSON.parse(text);
    document.header.map = mapId;
    files.set(suffix, encoder.encode(edit(suffix, JSON.stringify(document))));
  }
  return files;
}

/** Puts map `mapId`'s zip into the pack's folder of maps in the format, as `<name>.zip`. */
async function packZip(
  mapId: string,
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
  name: string = mapId,
): Promise<void> {
  await writeFile(join(base, DATA_FORMAT_MAPS_DIR, `${name}.zip`), mapZip(mapId, files));
}

function readPack(): Promise<FormatMap[]> {
  return readFormatMaps(
    { data: base },
    { names: PACK_NAMES, lowering: CORPUS_ROWS, grounds: CORPUS_GROUNDS, minimap: async () => MINIMAP },
  );
}

/** `text` of a meta document as a kept conversion's: origin `original`, without what only a made map
 *  records. */
function asOriginal(text: string): string {
  const meta = MetaDocument.parse(JSON.parse(text));
  const { created: _created, saved: _saved, ...identity } = meta.identity;
  const { checkedAgainst: _checked, ...kept } = meta;
  return JSON.stringify({ ...kept, identity, origin: { kind: 'original' } });
}

describe('readFormatMaps', () => {
  it('serves a map the pack carries in the format as a converted map is served, and lists it', async () => {
    await packZip(MAP_ID, committedFiles(MAP_ID));
    const [map, ...others] = await readPack();
    expect(others).toEqual([]);
    if (map === undefined) throw new Error('no map read');

    const stored = MetaDocument.parse(JSON.parse(committedMap().files.documents.meta ?? 'null'));
    const { listing } = stored;
    expect(MapsIndex.parse([map.index])).toEqual([map.index]);
    expect(map.index).toMatchObject({
      id: MAP_ID,
      provenance: { kind: 'mod', folder: `${DATA_FORMAT_MAPS_DIR}/${MAP_ID}.zip` },
      picture: stored.picture,
      minimap: true,
      multiplayerOnly: true,
      mode: { of: listing.mode?.of, name: listing.mode?.title },
      roomDefaults: listing.roomDefaults,
    });

    await writeShippedMaps(out, [], [], [map.served], TABLES);
    const names = await readdir(join(out, 'maps'));
    expect(names).toContain(`${MAP_ID}.map.png`);
    expect(new Uint8Array(await readFile(join(out, 'maps', `${MAP_ID}.map.png`)))).toEqual(MINIMAP);
    // What the game reads back is the map: every document and asset, valid against the same pack with
    // the game's people rules.
    const texts = new Map<MapFileSuffix, string>();
    for (const name of names.filter((each) => each.endsWith('.json')))
      texts.set(name.slice(MAP_ID.length) as MapFileSuffix, await readFile(join(out, 'maps', name), 'utf8'));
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
    expect(served.map?.meta.header.map).toBe(MAP_ID);
    expect([...(served.map?.subMaps.keys() ?? [])]).toEqual(stored.subMaps.map((subMap) => subMap.id));
  });

  it('fails the run naming each map that does not ship and why', async () => {
    const terrain: MapFileSuffix = '.terrain.json';
    await packZip(
      'broken',
      committedFiles('broken', (suffix, text) => (suffix === terrain ? '{' : text)),
    );
    await packZip(
      'longship',
      committedFiles('longship', (_suffix, text) =>
        text.replace('"vehicleType":"skiff"', '"vehicleType":"longship"'),
      ),
    );
    await packZip(COMMITTED_MAP_ID, committedFiles(COMMITTED_MAP_ID));
    await packZip(MAP_ID, committedFiles(MAP_ID), 'renamed');
    const failure = readPack();
    await expect(failure).rejects.toThrow(
      /maps\/format\/broken\.zip: map broken is refused at the parse stage: parse\.invalidJson in terrain/,
    );
    await expect(failure).rejects.toThrow(
      /maps\/format\/longship\.zip: map longship is refused at the \w+ stage: contentNames\.missing in script/,
    );
    await expect(failure).rejects.toThrow(
      `${COMMITTED_MAP_ID}.zip: map ${COMMITTED_MAP_ID} has an editor map's id`,
    );
    await expect(failure).rejects.toThrow(`renamed.zip: holds map ${MAP_ID}, so it is named ${MAP_ID}.zip`);
  });

  it('refuses a kept conversion whose terrain or sub-map script names what the pack lacks', async () => {
    const meta: MapFileSuffix = '.meta.json';
    const terrain: MapFileSuffix = '.terrain.json';
    const subMapScript = subMapDocumentSuffix('s1', 'script');
    const original = (mapId: string, edited: MapFileSuffix, edit: (text: string) => string) =>
      committedFiles(mapId, (suffix, text) =>
        suffix === meta ? asOriginal(text) : suffix === edited ? edit(text) : text,
      );
    await packZip(
      MAP_ID,
      original(MAP_ID, terrain, (text) => text),
    );
    expect((await readPack()).map((map) => map.index.id)).toEqual([MAP_ID]);

    await packZip(
      'menhir',
      original('menhir', terrain, (text) => text.replace('"boulder"', '"menhir"')),
    );
    await packZip(
      'skald',
      original('skald', subMapScript, (text) =>
        text.replace('"profession":"warden"', '"profession":"skald"'),
      ),
    );
    const failure = readPack();
    await expect(failure).rejects.toThrow(
      'menhir.zip: map menhir\'s terrain names what this pack lacks: object type "menhir"',
    );
    await expect(failure).rejects.toThrow(
      /skald\.zip: map skald's sub-map s1 script does not lower over this pack/,
    );
  });
});

describe('assertFormatMapIdsFree', () => {
  it('refuses a map whose id a converted map takes', async () => {
    await packZip(MAP_ID, committedFiles(MAP_ID));
    const maps = await readPack();
    expect(() => assertFormatMapIdsFree(maps, new Map([['other', 'maps/community/other']]))).not.toThrow();
    expect(() => assertFormatMapIdsFree(maps, new Map([[MAP_ID, 'maps/community/fjord_raid']]))).toThrow(
      `maps/format/${MAP_ID}.zip: map id ${MAP_ID} is the id of the map converted from maps/community/fjord_raid`,
    );
  });
});
