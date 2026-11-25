import {
  MAP_ADDITIONS_FILE,
  MAP_ADDITIONS_VERSION,
  mapDocumentsFingerprint,
  mapLobbySlots,
} from '@open-northland/data';
import { decodeTerrain, MetaDocument, writeMapDocument } from '@open-northland/data/map-format';
import { CIF_SLOT_DECODE_UNITS, type CifLine } from '@open-northland/formats/cif';
import { encodeMapDat, encodeMapSize, packMapLayer } from '@open-northland/formats/mapdat/index';
import { encodePcx } from '@open-northland/formats/pcx';
import { zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { encodeC2m } from '../../formats/test/fixtures/c2m.js';
import { buildCifPool, buildStringCif } from '../../formats/test/fixtures/cif.js';
import { buildMapDat } from '../../formats/test/fixtures/mapdat.js';
import { openZip } from '../src/archives/open.js';
import { type ConvertProgress, convertMapFolder, convertMapTree, renamedMap } from '../src/convert.js';
import { MapImportError, type MapImportFailure } from '../src/errors.js';
import { mapFiles } from '../src/files.js';
import { DEFAULT_IMPORT_LIMITS, NO_IMPORT_LIMITS } from '../src/limits.js';
import type { MapDatTerrainFile } from '../src/terrain/index.js';
import { treeFromFolder } from '../src/tree.js';
import { latin1, treeOf } from './support/folder.js';
import { liftableMapDat, mapDat, plaintextMap, TERRAIN_TABLES, under } from './support/maps.js';
import { testOpus } from './support/opus.js';

async function failure(promise: Promise<unknown>): Promise<{ kind: MapImportFailure; message: string }> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof MapImportError) return { kind: err.kind, message: err.message };
    throw err;
  }
  throw new Error('expected a MapImportError');
}

describe('convertMapTree', () => {
  it.each(['map.cif', 'text/pol/strings.cif'])(
    'refuses over-budget CIF expansion in %s instead of skipping the optional file',
    async (path) => {
      const cif = buildCifPool(latin1('\u0002string "repeated"\0'), new Uint8Array(1024 * 4));
      const tree = treeOf({ 'map.dat': mapDat(), [path]: cif });
      const result = await failure(
        convertMapTree(tree, {
          terrainTables: TERRAIN_TABLES,
          opus: testOpus,
          provenance: 'user',
          limits: { ...DEFAULT_IMPORT_LIMITS, cifDecodeUnits: 2 * CIF_SLOT_DECODE_UNITS },
        }),
      );
      expect(result).toMatchObject({ kind: 'too-large', message: expect.stringContaining('cif:') });
    },
  );

  it('shares the CIF budget across maps and localized tables in a pack', async () => {
    const pool = latin1('\u0001text\0');
    const cif = buildCifPool(pool, new Uint8Array(4));
    const tree = treeOf({
      'a/map.dat': mapDat(),
      'a/map.cif': cif,
      'b/map.dat': mapDat(),
      'b/text/pol/strings.cif': cif,
    });
    const units = CIF_SLOT_DECODE_UNITS + pool.length;
    expect(
      await failure(
        convertMapTree(tree, {
          terrainTables: TERRAIN_TABLES,
          opus: testOpus,
          provenance: 'catalog',
          limits: { ...DEFAULT_IMPORT_LIMITS, cifDecodeUnits: units, totalCifDecodeUnits: units * 2 - 1 },
        }),
      ),
    ).toMatchObject({ kind: 'too-large' });
    expect(
      (
        await convertMapTree(tree, {
          terrainTables: TERRAIN_TABLES,
          opus: testOpus,
          provenance: 'catalog',
          limits: { ...DEFAULT_IMPORT_LIMITS, cifDecodeUnits: units, totalCifDecodeUnits: units * 2 },
        })
      ).maps,
    ).toHaveLength(2);
  });

  it('converts a campaign pack: the main map and its sub-mission folder, each with its own id', async () => {
    const tree = treeOf({
      ...under('Kampania/Glowna', { ...plaintextMap('Glowna'), 'misc.inc': '[misc_maptype]\nmaptype 2\n' }),
      ...under('Kampania/Glowna_SUB1', {
        ...plaintextMap('Wyprawa'),
        'misc.inc': '[misc_maptype]\nmaptype 1\nmapcampaignid 0 7\n',
      }),
      'Kampania/changelog.txt': 'stray',
    });
    const { maps, skipped } = await convertMapTree(tree, {
      opus: testOpus,
      terrainTables: TERRAIN_TABLES,
      provenance: 'catalog',
    });
    expect(skipped).toEqual([]);
    expect(maps.map((m) => [m.id, m.folder])).toEqual([
      ['glowna', 'Kampania/Glowna'],
      ['glowna_sub1', 'Kampania/Glowna_SUB1'],
    ]);
    const [main, sub] = maps;
    expect(main?.meta).toEqual({
      name: { pol: 'Glowna' },
      description: { pol: 'Opis' },
      mapTypes: [2],
      provenance: { kind: 'catalog', folder: 'Kampania/Glowna' },
    });
    expect(sub?.meta.campaign).toEqual({ campaignId: 0, missionId: 7 });
    expect([sub?.terrainDocument.width, sub?.terrainDocument.height]).toEqual([2, 1]);
    expect(sub?.script?.players.map((p) => p.player)).toEqual([0, 1]);
    expect(sub?.script?.source?.file).toBe('Kampania/Glowna_SUB1/player.inc+mission.inc+misc.inc');
    expect(sub?.index).toMatchObject({
      id: 'glowna_sub1',
      campaign: { campaignId: 0, missionId: 7 },
      name: { pol: 'Wyprawa' },
      minimap: false,
    });
    expect(sub?.index.picture).toBeUndefined();
    expect(sub?.documents.strings.texts).toEqual({ t0: { pol: 'Wyprawa' }, t1: { pol: 'Opis' } });
  });

  it('fingerprints one map the same under two folder paths, as the served documents hash', async () => {
    const files = { ...plaintextMap('Wyspa'), 'misc.inc': '[misc_maptype]\nmaptype 2\n' };
    const [first] = (
      await convertMapTree(treeOf(under('maps/community/Wyspa', files)), {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'mod',
      })
    ).maps;
    const [second] = (
      await convertMapTree(treeOf(under('Wyspa', files)), {
        opus: testOpus,
        terrainTables: TERRAIN_TABLES,
        provenance: 'catalog',
      })
    ).maps;
    if (first === undefined || second === undefined) throw new Error('no map');
    expect(first.script?.source?.file).not.toBe(second.script?.source?.file);
    expect(first.index.fingerprint).toBe(second.index.fingerprint);
    const served = mapFiles(first);
    const read = (name: string): unknown => {
      const file = served.get(name);
      return file === undefined ? null : JSON.parse(String(file));
    };
    expect(first.index.fingerprint).toBe(
      mapDocumentsFingerprint({ map: read('wyspa.json'), script: read('wyspa.script.json') }),
    );
  });

  it('names a map at the tree root after the import, and classifies provenance per folder', async () => {
    const tree = treeOf(plaintextMap('Wyspa'));
    const { maps } = await convertMapTree(tree, {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: () => 'user',
      rootName: 'Wyspa Egejska',
    });
    expect(maps[0]?.id).toBe('wyspa_egejska');
    expect(maps[0]?.meta.provenance).toEqual({ kind: 'user', folder: 'Wyspa Egejska' });
  });

  it('converts the map of a .c2m nested in a zip under the export name', async () => {
    const c2m = encodeC2m({ 'map.dat': mapDat(), 'map.cif': new Uint8Array(3) });
    const tree = await openZip(zipSync({ 'TGC_English.c2m': c2m }));
    const { maps } = await convertMapTree(tree, {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'catalog',
    });
    expect(maps.map((m) => m.id)).toEqual(['tgc_english']);
  });

  it('fails a tree without map.dat as no-map', async () => {
    const tree = treeOf({ 'Map/map.ini': '[misc_maptype]\nmaptype 1\n' });
    expect(
      (
        await failure(
          convertMapTree(tree, { terrainTables: TERRAIN_TABLES, opus: testOpus, provenance: 'catalog' }),
        )
      ).kind,
    ).toBe('no-map');
  });

  it('skips an undecodable map.dat beside a good one, and fails decode-failed when none decodes', async () => {
    const broken = { 'Broken/map.dat': latin1('not a map') };
    const { maps, skipped } = await convertMapTree(
      treeOf({ ...broken, ...under('Good', plaintextMap('G')) }),
      {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'catalog',
      },
    );
    expect(maps.map((m) => m.id)).toEqual(['good']);
    expect(skipped).toEqual([
      { folder: 'Broken', message: expect.stringMatching(/^Broken\/map\.dat: mapdat:/) },
    ]);
    const all = await failure(
      convertMapTree(treeOf(broken), {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'catalog',
      }),
    );
    expect(all.kind).toBe('decode-failed');
    expect(all.message).toMatch(/mapdat:/);
  });

  it('fails a map whose lsiz declares more cells than the limit as too-large, beside a good map', async () => {
    const side = Math.sqrt(DEFAULT_IMPORT_LIMITS.cells) + 1;
    const huge = encodeMapDat([
      { tag: 'lsiz', version: 1, payload: encodeMapSize({ width: side, height: side }) },
      { tag: 'lmlt', version: 1, payload: packMapLayer(new Uint8Array(4)) },
    ]);
    const tree = treeOf({ 'Huge/map.dat': huge, ...under('Good', plaintextMap('G')) });
    const result = await failure(
      convertMapTree(tree, { terrainTables: TERRAIN_TABLES, opus: testOpus, provenance: 'catalog' }),
    );
    expect(result.kind).toBe('too-large');
    expect(result.message).toMatch(/^Huge\/map\.dat: mapdat: lsiz/);
  });

  it('fails a map picture over the pixel limit as too-large, and converts it within the limit', async () => {
    const pixels = new Uint8Array(12).fill(1);
    const picture = encodePcx({ width: 4, height: 3, pixels, palette: new Uint8Array(768) });
    const tree = treeOf(under('M', { ...plaintextMap('M'), 'minimap/minimap.pcx': picture }));
    const limits = (picturePixels: number) => ({ ...DEFAULT_IMPORT_LIMITS, picturePixels });
    const over = await failure(
      convertMapTree(tree, {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'catalog',
        limits: limits(pixels.length - 1),
      }),
    );
    expect(over.kind).toBe('too-large');
    const within = await convertMapTree(tree, {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'catalog',
      limits: limits(pixels.length),
    });
    const [map] = within.maps;
    const menuPicture = map?.documents.meta.picture;
    expect(menuPicture === undefined ? undefined : map?.assets.get(menuPicture)?.type).toBe('image/png');
    expect(map?.index.picture).toBe(menuPicture);
  });

  it('bounds retained campaign cells before decoding the map that exceeds the remaining budget', async () => {
    const tree = treeOf({ ...under('A', plaintextMap('A')), ...under('B', plaintextMap('B')) });
    const progress: ConvertProgress[] = [];
    const limits = { ...DEFAULT_IMPORT_LIMITS, cells: 2, totalCells: 3 };
    const result = await failure(
      convertMapTree(tree, {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'catalog',
        limits,
        onProgress: (p) => progress.push(p),
      }),
    );
    expect(result.kind).toBe('too-large');
    expect(progress.filter((p) => p.folder === 'B').map((p) => p.stage)).toEqual(['terrain']);
    const within = await convertMapTree(tree, {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'catalog',
      limits: { ...limits, totalCells: 4 },
    });
    expect(within.maps).toHaveLength(2);
  });

  it('reports every stage per map, and optional-file problems as warnings', async () => {
    const progress: ConvertProgress[] = [];
    const onWarning = vi.fn();
    const tree = treeOf(under('M', { ...plaintextMap('M'), 'minimap/minimap.pcx': latin1('broken') }));
    await convertMapTree(tree, {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'catalog',
      onProgress: (p) => progress.push(p),
      onWarning,
    });
    expect(progress.map((p) => p.stage)).toEqual([
      'terrain',
      'entities',
      'strings',
      'meta',
      'script',
      'briefing',
      'picture',
      'minimap',
    ]);
    expect(progress[0]).toEqual({ folder: 'M', index: 0, total: 1, stage: 'terrain' });
    expect(onWarning).toHaveBeenCalledWith(
      expect.stringMatching(/^map M\/map\.dat: minimap picture undecodable/),
    );
  });

  it('passes the decoded terrain to the caller-supplied minimap rasterizer', async () => {
    const tree = treeOf(under('M', plaintextMap('M')));
    const minimap = vi.fn(async () => Uint8Array.of(9));
    const map = await convertMapFolder(tree, 'm', {
      opus: testOpus,
      terrainTables: TERRAIN_TABLES,
      provenance: 'mod',
      minimap,
    });
    expect(minimap).toHaveBeenCalledWith(expect.objectContaining({ width: 2, height: 1 }));
    expect(map.minimap).toEqual(Uint8Array.of(9));
    expect(map.index.minimap).toBe(true);
  });

  it('lifts the terrain after its object edits into a v1 document', async () => {
    const felled = {
      version: MAP_ADDITIONS_VERSION,
      objects: [{ hx: 2, hy: 1, from: { type: 'tree pine', level: 3, owner: null }, to: null }],
    };
    const files = { 'map.dat': liftableMapDat(), [MAP_ADDITIONS_FILE]: JSON.stringify(felled) };
    const map = await convertMapFolder(treeOf(files), '', {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'mod',
      id: 'felled',
    });
    const document = map.terrainDocument;
    expect(document.header.map).toBe('felled');
    const { objects, roads } = decodeTerrain(document);
    expect(objects.nodes).toEqual(Uint32Array.from([9]));
    expect(roads.nodes).toEqual(Uint32Array.from([1, 2, 15]));
  });

  it('renames a converted map together with its index row and its terrain document', async () => {
    const files = { 'map.dat': liftableMapDat() };
    const map = await convertMapFolder(treeOf(files), '', {
      opus: testOpus,
      terrainTables: TERRAIN_TABLES,
      provenance: 'mod',
    });
    const renamed = renamedMap(map, 'user-abc-1');
    expect([renamed.id, renamed.index.id, renamed.terrainDocument.header.map]).toEqual([
      'user-abc-1',
      'user-abc-1',
      'user-abc-1',
    ]);
    expect([...mapFiles(renamed).keys()]).toContain('user-abc-1.json');
  });

  it('fails a map the terrain lift cannot take, or whose document the loader would refuse', async () => {
    const convert = (dat: Uint8Array) =>
      convertMapFolder(treeOf({ 'map.dat': dat }), '', {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'mod',
      });
    await expect(convert(buildMapDat(2, 1, [2, 2, 5, 5, 2, 2, 5, 5]))).rejects.toMatchObject({
      kind: 'decode-failed',
      message: expect.stringMatching(/no ground lanes/),
    });
    await expect(convert(liftableMapDat(['tree pine', 'tree pine']))).rejects.toMatchObject({
      kind: 'decode-failed',
      message: expect.stringMatching(
        /no valid terrain document: objects\.types\.1 repeats the name "tree pine"/,
      ),
    });
  });
});

describe('mapFiles', () => {
  it('names each document after the map id, compact JSON with a trailing newline', async () => {
    const { maps } = await convertMapTree(treeOf(under('Arena', plaintextMap('Arena'))), {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'catalog',
    });
    const [map] = maps;
    if (map === undefined) throw new Error('no map');
    const files = mapFiles(map);
    expect([...files.keys()]).toEqual([
      'arena.json',
      'arena.strings.json',
      'arena.meta.json',
      'arena.script.json',
      'arena.briefing.json',
    ]);
    expect(files.get('arena.meta.json')).toBe(writeMapDocument(MetaDocument, map.documents.meta));
    expect(files.get('arena.script.json')).toBe(`${JSON.stringify(map.script)}\n`);
  });

  it('converts the briefing voices the pages speak and the folder ships to recordings, per language', async () => {
    const wav = pcmWav(PCM_16_BIT, [0, 0]);
    const tree = treeOf({
      ...plaintextMap('Voiced'),
      'mission.inc': '[MissionData]\ndebuginfo "Briefing"\nresult "PlayCutscene" 0 1\n',
      'text/pol/briefings/0000.hlt': '<onscreencallback:2000,1,0>\nslowo\n<onscreencallback:2000,2,0>\n',
      'text/pol/briefings/briefings.txt': '',
      'text/eng/briefings/0000.hlt': '<onscreencallback:2000,3,0>\nword\n',
      'text/eng/briefings/briefings.txt': '',
      'SFX/POL/0001.wav': wav,
      'sfx/eng/0003.wav': latin1('not a wav'),
      'sfx/pol/0009.wav': wav,
    });
    const warnings: string[] = [];
    const map = await convertMapFolder(tree, '', {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'user',
      rootName: 'Voiced',
      onWarning: (message) => warnings.push(message),
    });
    const [page] = map.documents.briefing.pages;
    const recording = page !== undefined && 'voices' in page ? page.voices?.pol?.['1'] : undefined;
    expect(page !== undefined && 'voices' in page ? page.voices : undefined).toEqual({
      pol: { '1': recording },
    });
    expect(map.documents.meta.assets).toEqual([
      { id: recording, type: 'audio/ogg', bytes: expect.any(Number) },
    ]);
    expect(map.index.narration).toEqual(['pol']);
    const ogg = mapFiles(map).get(`voiced.asset-${recording}.ogg`);
    expect(ogg instanceof Uint8Array && new TextDecoder().decode(ogg.subarray(0, 4))).toBe('OggS');
    expect(warnings).toEqual([expect.stringContaining('sfx/eng/0003.wav is not a wav')]);
  });

  it('leaves out a voice that does not decode or holds no sound', async () => {
    const tree = treeOf({
      ...plaintextMap('Voiced'),
      'mission.inc': '[MissionData]\ndebuginfo "Briefing"\nresult "PlayCutscene" 0 1\n',
      'text/pol/briefings/0000.hlt':
        '<onscreencallback:2000,1,0>\n<onscreencallback:2000,2,0>\n<onscreencallback:2000,3,0>\n',
      'text/pol/briefings/briefings.txt': '',
      'sfx/pol/0001.wav': pcmWav(PCM_24_BIT, [0, 0, 0]),
      'sfx/pol/0002.wav': pcmWav(PCM_16_BIT, []),
      'sfx/pol/0003.wav': pcmWav(PCM_8_BIT, [128]),
    });
    const warnings: string[] = [];
    const map = await convertMapFolder(tree, '', {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'user',
      rootName: 'Voiced',
      onWarning: (message) => warnings.push(message),
    });
    const [page] = map.documents.briefing.pages;
    expect(
      Object.keys((page !== undefined && 'voices' in page ? page.voices?.pol : undefined) ?? {}),
    ).toEqual(['3']);
    expect(warnings).toEqual([
      expect.stringContaining('sfx/pol/0001.wav is not a playable wav'),
      expect.stringContaining('sfx/pol/0002.wav holds no sound'),
    ]);
  });
});

const PCM_8_BIT = 8;
const PCM_16_BIT = 16;
const PCM_24_BIT = 24;
const WAVE_FORMAT_PCM = 1;
const MONO = 1;
const RATE = 22050;
const FMT_BYTES = 16;

/** A mono PCM wav of `bits` per sample holding `data`. */
function pcmWav(bits: number, data: readonly number[]): Uint8Array {
  const u16 = (v: number): string => String.fromCharCode(v & 0xff, (v >>> 8) & 0xff);
  const u32 = (v: number): string => u16(v & 0xffff) + u16(v >>> 16);
  const blockAlign = bits / PCM_8_BIT;
  const fmt = `fmt ${u32(FMT_BYTES)}${u16(WAVE_FORMAT_PCM)}${u16(MONO)}${u32(RATE)}${u32(0)}${u16(blockAlign)}${u16(bits)}`;
  const body = `WAVE${fmt}data${u32(data.length)}${String.fromCharCode(...data)}`;
  return latin1(`RIFF${u32(body.length)}${body}`);
}

describe('treeFromFolder', () => {
  it('reads only the files a conversion knows', async () => {
    const read = vi.fn(async (path: string) => latin1(path));
    const tree = await treeFromFolder(
      [
        'Map\\map.dat',
        'Map/readme.txt',
        'Map/Text/POL/strings.ini',
        'Map/SFX/pol/0001.wav',
        'Map/sfx/pol/intro.wav',
        'Map/sfx/xyz/0002.wav',
      ],
      read,
    );
    expect(read.mock.calls.map(([path]) => path)).toEqual([
      'Map\\map.dat',
      'Map/Text/POL/strings.ini',
      'Map/SFX/pol/0001.wav',
    ]);
    expect([...tree.names.values()]).toEqual([
      'Map/map.dat',
      'Map/Text/POL/strings.ini',
      'Map/SFX/pol/0001.wav',
    ]);
  });
});

it('reports expanding briefing includes as too-large before retaining a map', async () => {
  const include = '<include:f,b>';
  const tree = treeOf({
    ...plaintextMap('Expansion'),
    'mission.inc': '[MissionData]\ndebuginfo "Briefing"\nresult "PlayCutscene" 0 1\n',
    'text/pol/briefings/0000.hlt': include,
    'text/pol/briefings/briefings.txt': `[blockstart:b]\nword ${include.repeat(20)}\n[blockend:b]`,
  });
  expect(
    (
      await failure(
        convertMapTree(tree, {
          terrainTables: TERRAIN_TABLES,
          opus: testOpus,
          provenance: 'user',
          hypertextBudget: { remaining: 16 * 1024 * 1024 },
        }),
      )
    ).kind,
  ).toBe('too-large');
});

it('shares the briefing expansion allowance across maps in a pack', async () => {
  const files = {
    ...plaintextMap('Briefing'),
    'mission.inc': '[MissionData]\ndebuginfo "Briefing"\nresult "PlayCutscene" 0 1\n',
    'text/pol/briefings/0000.hlt': 'word',
    'text/pol/briefings/briefings.txt': '',
  };
  const tree = treeOf({ ...under('a', files), ...under('b', files) });
  expect(
    (
      await failure(
        convertMapTree(tree, {
          opus: testOpus,
          terrainTables: TERRAIN_TABLES,
          provenance: 'user',
          hypertextBudget: { remaining: 12 },
        }),
      )
    ).kind,
  ).toBe('too-large');
  expect(
    (
      await convertMapTree(tree, {
        terrainTables: TERRAIN_TABLES,
        opus: testOpus,
        provenance: 'user',
        hypertextBudget: { remaining: 16 },
      })
    ).maps,
  ).toHaveLength(2);
});

it('keeps untrusted briefing limits while explicitly trusted folder and pack conversions are unlimited', async () => {
  const files = {
    ...plaintextMap('Long briefing'),
    'mission.inc': '[MissionData]\ndebuginfo "Briefing"\nresult "PlayCutscene" 0 1\n',
    'text/pol/briefings/0000.hlt': 'x'.repeat(DEFAULT_IMPORT_LIMITS.hypertextCharacters),
    'text/pol/briefings/briefings.txt': '',
  };
  const tree = treeOf({ ...under('a', files), ...under('b', files), ...under('c', files) });
  for (const provenance of ['catalog', 'user', 'mod'] as const) {
    expect(
      (await failure(convertMapTree(tree, { terrainTables: TERRAIN_TABLES, opus: testOpus, provenance })))
        .kind,
    ).toBe('too-large');
  }
  const trusted = {
    terrainTables: TERRAIN_TABLES,
    opus: testOpus,
    provenance: 'mod' as const,
    limits: NO_IMPORT_LIMITS,
  };
  expect((await convertMapFolder(tree, 'a', trusted)).documents.briefing.pages).toHaveLength(1);
  expect((await convertMapTree(tree, trusted)).maps).toHaveLength(3);
});

it('serves the authored units in the script, an otherwise empty one when no script decodes', async () => {
  const units = '[StaticObjects]\nsethuman 0 "viking" "civilist" 0 0 1 0\n';
  const scripted = await convertMapFolder(
    treeOf({ ...plaintextMap('Wyspa'), 'staticobjects.inc': units }),
    '',
    { terrainTables: TERRAIN_TABLES, opus: testOpus, provenance: 'user' },
  );
  expect(scripted.script?.entities?.humans).toHaveLength(1);
  const unscripted = await convertMapFolder(treeOf({ 'map.dat': mapDat(), 'staticobjects.inc': units }), '', {
    terrainTables: TERRAIN_TABLES,
    opus: testOpus,
    provenance: 'user',
  });
  const { script } = unscripted;
  if (script === undefined) throw new Error('the units came without a script');
  expect(script.entities?.humans).toHaveLength(1);
  expect(mapLobbySlots(script)).toEqual([]);
});

it('corrects map CIF by source folder path even when the published campaign id is remapped', async () => {
  const cif = buildStringCif([
    { level: 1, text: 'MissionData' },
    { level: 2, text: 'debuginfo "sample"' },
    { level: 2, text: 'goal "True"' },
    { level: 1, text: 'StaticObjects' },
    { level: 2, text: 'sethuman 0 "viking" "civilist" 0 0 1 0' },
  ]);
  const tree = treeOf({ 'Campaign/Stage/map.dat': mapDat(), 'Campaign/Stage/map.cif': cif });
  const hook = vi.fn((file: string, bytes: Uint8Array, lines: readonly CifLine[]) => {
    expect(file).toBe('Campaign/Stage/map.cif');
    expect(bytes).toEqual(cif);
    return lines.map((line) =>
      line.text === 'goal "True"' ? { ...line, text: 'goal "GoodsGlobal" 0 "crockery" 1' } : line,
    );
  });
  const converted = await convertMapFolder(tree, 'campaign/stage', {
    terrainTables: TERRAIN_TABLES,
    opus: testOpus,
    provenance: 'mod',
    id: 'published-stage',
    correctCifLines: hook,
  });
  expect(hook).toHaveBeenCalledOnce();
  expect(converted.id).toBe('published-stage');
  expect(converted.script?.missions[0]?.goals[0]?.values).toEqual(['GoodsGlobal', '0', 'crockery', '1']);
  expect(converted.script?.entities?.humans).toHaveLength(1);
});

it('propagates a CIF correction refusal instead of silently dropping optional map layers', async () => {
  const tree = treeOf({
    'map.dat': mapDat(),
    'map.cif': buildStringCif([{ level: 1, text: 'MissionData' }]),
  });
  await expect(
    convertMapFolder(tree, '', {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'mod',
      correctCifLines: () => {
        throw new Error('source correction refused');
      },
    }),
  ).rejects.toThrow('source correction refused');
});

it('names a root map CIF without the display root name or a leading slash', async () => {
  const tree = treeOf({
    'map.dat': mapDat(),
    'map.cif': buildStringCif([{ level: 1, text: 'MissionData' }]),
  });
  const files: string[] = [];
  await convertMapFolder(tree, '', {
    terrainTables: TERRAIN_TABLES,
    opus: testOpus,
    provenance: 'user',
    rootName: 'Display name',
    id: 'published',
    correctCifLines: (file, _bytes, lines) => {
      files.push(file);
      return lines;
    },
  });
  expect(files).toEqual(['map.cif']);
});

it('corrects the decoded landscape objects by the map.dat tree path before the terrain is served', async () => {
  const dat = mapDat();
  const tree = treeOf({ 'Campaign/Stage/map.dat': dat });
  const objects = { types: ['wall_02'], placements: [1, 1, 0], levels: [100], owners: [5] };
  const hook = vi.fn((file: string, bytes: Uint8Array, terrain: MapDatTerrainFile) => {
    expect(file).toBe('Campaign/Stage/map.dat');
    expect(bytes).toEqual(dat);
    expect(terrain.objects).toBeUndefined();
    return objects;
  });
  const converted = await convertMapFolder(tree, 'campaign/stage', {
    terrainTables: TERRAIN_TABLES,
    opus: testOpus,
    provenance: 'mod',
    id: 'published-stage',
    correctObjects: hook,
  });
  expect(hook).toHaveBeenCalledOnce();
  // The node of (1, 1) on the 4-node-wide lattice of the 2 x 1 map.
  const lifted = decodeTerrain(converted.terrainDocument).objects;
  expect([lifted.types, lifted.nodes, lifted.level, lifted.owners.seats]).toEqual([
    ['wall_02'],
    Uint32Array.of(5),
    Uint8Array.of(100),
    Uint8Array.of(5),
  ]);
  await expect(
    convertMapFolder(tree, 'campaign/stage', {
      terrainTables: TERRAIN_TABLES,
      opus: testOpus,
      provenance: 'mod',
      correctObjects: () => {
        throw new Error('source correction refused');
      },
    }),
  ).rejects.toThrow('source correction refused');
});
