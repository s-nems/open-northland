import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodePcx } from '@open-northland/formats/pcx';
import { decodePng } from '@open-northland/formats/png';
import { MAX_TEXT_CHARS, MetaDocument, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { DEFAULT_IMPORT_LIMITS, mapIdFromPath } from '@open-northland/map-import';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildStringCif } from '../../../../../packages/formats/test/fixtures/cif.js';
import { rampPalette } from '../../../../../packages/formats/test/fixtures/palette.js';
import { groundedMapDat, TABLES } from '../../../../../packages/map-import/test/support/maps.js';
import { collectReport } from '../../../src/report.js';
import { assertStaticVerbsKnown } from '../../../src/stages/maps/index.js';
import { makeTempDir } from '../../support/game-tree.js';
import { shipBaseMaps } from '../../support/shipped-maps.js';

describe('convertMapDatTree', () => {
  let root: string;
  let game: string;
  let out: string;

  beforeEach(async () => {
    root = (await makeTempDir('mapdat')).path;
    game = join(root, 'game');
    out = join(root, 'out');
    await mkdir(join(game, 'maps/community', 'tutorial_002'), { recursive: true });
    await mkdir(join(game, 'maps/community', 'forteca'), { recursive: true });
    await writeFile(
      join(game, 'maps/community', 'tutorial_002', 'map.dat'),
      groundedMapDat(2, 1, [
        3,
        3,
        6,
        6, // half-cell row 0
        3,
        3,
        6,
        6, // half-cell row 1
      ]),
    );
    await writeFile(join(game, 'maps/community', 'forteca', 'map.dat'), groundedMapDat(1, 1, [2, 2, 2, 2]));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('writes maps/<id>.terrain.json for every map.dat, sorted by rel path, id from folder', async () => {
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.map((d) => d.id)).toEqual(['forteca', 'tutorial_002']); // sorted by rel path
    expect(done.find((d) => d.id === 'tutorial_002')).toMatchObject({ width: 2, height: 1 });

    const grid = JSON.parse(await readFile(join(out, 'maps', 'tutorial_002.terrain.json'), 'utf8'));
    expect(grid).toMatchObject({ header: { document: 'terrain', map: 'tutorial_002' }, width: 2, height: 1 });
    // The id joins onto the same-folder map.cif's MapInfo id.
    expect(done.map((d) => d.id)).toContain(mapIdFromPath(join('maps/community', 'tutorial_002', 'map.dat')));
  });

  it('preserves trusted shipped maps whose briefings exceed the public import budget', async () => {
    const dir = join(game, 'maps/community', 'forteca');
    const briefings = join(dir, 'text', 'pol', 'briefings');
    await mkdir(briefings, { recursive: true });
    await writeFile(
      join(dir, 'mission.inc'),
      '[MissionData]\ndebuginfo "Briefing"\nresult "PlayCutscene" 0 1\n',
    );
    await writeFile(join(briefings, 'briefings.txt'), '');
    // Paragraphs each as long as the format holds one, an empty line (`\n\n`) between them, that
    // together pass the public budget.
    const paragraphs = Math.ceil(DEFAULT_IMPORT_LIMITS.hypertextCharacters / MAX_TEXT_CHARS) + 1;
    await writeFile(join(briefings, '0000.hlt'), `${'x'.repeat(MAX_TEXT_CHARS)}\\n\\n`.repeat(paragraphs));
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.map(({ id }) => id)).toContain('forteca');
    expect((await readFile(join(out, 'maps', 'forteca.briefing.json'))).byteLength).toBeGreaterThan(
      DEFAULT_IMPORT_LIMITS.hypertextCharacters,
    );
  });

  it('skips a stray map.dat in the Text/ string-table subfolder of a map folder', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002', 'Text');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'map.dat'), groundedMapDat(1, 1, [2, 2, 2, 2]));
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.map((d) => d.id)).toEqual(['forteca', 'tutorial_002']); // no ghost `text` map
    await expect(readFile(join(out, 'maps', 'text.terrain.json'))).rejects.toThrow();
  });

  it('drops the artifacts of a map that vanished from the source between runs', async () => {
    await shipBaseMaps({ data: game }, out, TABLES);
    await readFile(join(out, 'maps', 'forteca.terrain.json')); // emitted on the first run
    await rm(join(game, 'maps/community', 'forteca'), { recursive: true, force: true });
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.map((d) => d.id)).toEqual(['tutorial_002']);
    await expect(readFile(join(out, 'maps', 'forteca.terrain.json'))).rejects.toThrow();
  });

  it('skips and reports a malformed map.dat instead of aborting the batch', async () => {
    await writeFile(join(game, 'maps/community', 'forteca', 'map.dat'), Uint8Array.from([0, 1, 2, 3]));
    const { result: done, report } = await collectReport(() => shipBaseMaps({ data: game }, out, TABLES));
    expect(done.map((d) => d.id)).toEqual(['tutorial_002']); // the good one still converts
    expect(report.missing).toEqual([
      {
        stage: 'maps',
        subject: 'maps/community/forteca',
        reason: expect.stringMatching(/^maps\/community\/forteca\/map\.dat: mapdat: /),
      },
    ]);
  });

  it('reads the placements from map.ini when a flattened folder ships no staticobjects.inc', async () => {
    const dir = join(game, 'maps/community', 'forteca');
    await writeFile(
      join(dir, 'map.ini'),
      [
        "<CULTURES_CIF_BEGIN><0000><00000000> Don't modify this line!",
        '[MissionData]',
        'goal "HumansDied" 5',
        '[StaticObjects]',
        'sethuman 0 "viking" "collector" 1 1 5 0',
      ].join('\r\n'),
    );
    await shipBaseMaps({ data: game }, out, TABLES);
    const people = async () => {
      const script = ScriptDocument.parse(
        JSON.parse(await readFile(join(out, 'maps', 'forteca.script.json'), 'utf8')),
      );
      return script.units.map((unit) =>
        unit.kind === 'person' ? [unit.tribe, unit.profession, unit.seat, unit.hx, unit.hy] : [unit.kind],
      );
    };
    expect(await people()).toEqual([['viking', 'collector', 0, 1, 1]]);

    // The included file is the usual home and wins when both carry the section.
    await writeFile(
      join(dir, 'staticobjects.inc'),
      '[StaticObjects]\nsethuman 1 "frank" "collector" 1 0 0 0\n',
    );
    await shipBaseMaps({ data: game }, out, TABLES);
    expect(await people()).toEqual([['frank', 'collector', 1, 1, 0]]);
  });

  it('reports a [StaticObjects] verb the decoder does not know, which then fails the run', async () => {
    await writeFile(
      join(game, 'maps/community', 'forteca', 'staticobjects.inc'),
      '[StaticObjects]\nsethuman 0 "viking" "woman" 1 2 0 0\nAdoptHuman 1 2\nMARRY 1 2 3 4\n',
    );
    // The units ride in the script, so the map ships one.
    await writeFile(join(game, 'maps/community', 'forteca', 'mission.inc'), '[MissionData]\ngoal "True"\n');
    const { result: done, report } = await collectReport(() => shipBaseMaps({ data: game }, out, TABLES));
    expect(report.missing).toEqual([]);
    expect(report.notes).toContainEqual(
      'map maps/community/forteca/map.dat: unknown [StaticObjects] verb(s) skipped: AdoptHuman',
    );
    expect(done.find((d) => d.id === 'forteca')?.unknownStaticVerbs).toEqual(['AdoptHuman']);
    expect(done.find((d) => d.id === 'tutorial_002')?.unknownStaticVerbs).toEqual([]);
    expect(() => assertStaticVerbsKnown(done)).toThrow(/forteca \(AdoptHuman\)/);
    expect(() => assertStaticVerbsKnown(done.filter((d) => d.id !== 'forteca'))).not.toThrow();
  });

  /** Raw single-byte string → bytes (for CP1250 fixtures written verbatim to disk). */
  const rawBytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
  /** The meta document the stage served for map `id`. */
  const metaOf = async (id: string): Promise<MetaDocument> =>
    MetaDocument.parse(JSON.parse(await readFile(join(out, 'maps', `${id}.meta.json`), 'utf8')));

  it('emits provenance metadata even without text, picture or minimap', async () => {
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    const index = done.find((d) => d.id === 'forteca')?.index;
    expect([index?.picture, index?.minimap]).toEqual([undefined, false]);
    const meta = await metaOf('forteca');
    expect(meta).toMatchObject({
      title: { pol: 'forteca' },
      origin: { kind: 'original', folder: 'maps/community/forteca' },
    });
    expect(meta.description).toBeUndefined();
    expect((await readdir(join(out, 'maps'))).filter((file) => file.startsWith('forteca.asset-'))).toEqual(
      [],
    );
    await expect(readFile(join(out, 'maps', 'forteca.map.png'))).rejects.toThrow();
  });

  it('emits the meta sidecar from text/pol/strings.ini (CP1250, observed 0/1 string ids) + the picture PNG', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    // "BŁĘKIT" with CP1250 bytes (Ł=0xA3, Ę=0xCA) - the map strings' real codepage.
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    await writeFile(
      join(dir, 'text', 'pol', 'strings.ini'),
      rawBytes('[text]\nstringn 0 "B\xa3\xcaKIT"\nstringn 1 "Opis mapy"\n'),
    );
    await mkdir(join(dir, 'minimap'), { recursive: true });
    await writeFile(
      join(dir, 'minimap', 'minimap.pcx'),
      encodePcx({ width: 2, height: 1, pixels: Uint8Array.from([1, 2]), palette: rampPalette() }),
    );
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    const picture = done.find((d) => d.id === 'tutorial_002')?.index.picture;
    expect(picture).toBeDefined();
    const meta = JSON.parse(await readFile(join(out, 'maps', 'tutorial_002.meta.json'), 'utf8'));
    expect(meta).toMatchObject({ title: { pol: 'BŁĘKIT' }, description: { pol: 'Opis mapy' }, picture });
    const png = await decodePng(await readFile(join(out, 'maps', `tutorial_002.asset-${picture}.png`)));
    expect({ width: png.width, height: png.height }).toEqual({ width: 2, height: 1 });
  });

  it('rasterizes a minimap for every map beside the authored picture, each in its own file', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    await mkdir(join(dir, 'minimap'), { recursive: true });
    await writeFile(
      join(dir, 'minimap', 'minimap.pcx'),
      encodePcx({ width: 2, height: 1, pixels: Uint8Array.from([1, 2]), palette: rampPalette() }),
    );
    const synthesized = Uint8Array.of(7, 7, 7);
    const done = await shipBaseMaps({ data: game }, out, TABLES, async () => synthesized);
    expect(
      done.map(({ id, index }) => ({ id, picture: index.picture !== undefined, minimap: index.minimap })),
    ).toEqual([
      { id: 'forteca', picture: false, minimap: true },
      { id: 'tutorial_002', picture: true, minimap: true },
    ]);
    expect(new Uint8Array(await readFile(join(out, 'maps', 'forteca.map.png')))).toEqual(synthesized);
    expect(new Uint8Array(await readFile(join(out, 'maps', 'tutorial_002.map.png')))).toEqual(synthesized);
    expect((await readdir(join(out, 'maps'))).filter((file) => file.startsWith('forteca.asset-'))).toEqual(
      [],
    );
    const asset = done.find((d) => d.id === 'tutorial_002')?.index.picture;
    const picture = await decodePng(await readFile(join(out, 'maps', `tutorial_002.asset-${asset}.png`)));
    expect({ width: picture.width, height: picture.height }).toEqual({ width: 2, height: 1 });
  });

  it('emits every shipped language and resolves the string ids from the map.cif misc_mapname header', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    // The header names non-default string ids (the tutorial maps really use 99/98).
    await writeFile(
      join(dir, 'map.cif'),
      buildStringCif([
        { level: 1, text: 'logiccontrol' },
        { level: 2, text: 'mapsize 2 1' },
        { level: 2, text: 'mapguid 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16' },
        { level: 1, text: 'misc_mapname' },
        { level: 2, text: 'mapnamestringid 99' },
        { level: 2, text: 'mapdescriptionstringid 98' },
      ]),
    );
    for (const [lang, name] of [
      ['pol', 'Samotnia'],
      ['eng', 'Hermitage'],
    ] as const) {
      await mkdir(join(dir, 'text', lang), { recursive: true });
      await writeFile(
        join(dir, 'text', lang, 'strings.ini'),
        rawBytes(`[text]\nstringn 99 "${name}"\nstringn 98 "Desc ${lang}"\n`),
      );
    }
    await shipBaseMaps({ data: game }, out, TABLES);
    const meta = await metaOf('tutorial_002');
    expect(meta).toMatchObject({
      title: { pol: 'Samotnia', eng: 'Hermitage' },
      description: { pol: 'Desc pol', eng: 'Desc eng' },
    });
  });

  it('resolves the map cif case-insensitively (a mixed-case Map.CIF still yields its header)', async () => {
    // The map folders mix casing freely, so the cif read resolves by directory listing like every
    // sibling read here. This bites only on a case-sensitive filesystem (Linux CI): on a
    // case-insensitive one the plain `join(dir, 'map.cif')` would find `Map.CIF` anyway.
    const dir = join(game, 'maps/community', 'tutorial_002');
    await writeFile(
      join(dir, 'Map.CIF'),
      buildStringCif([
        { level: 1, text: 'misc_mapname' },
        { level: 2, text: 'mapnamestringid 99' },
        { level: 2, text: 'mapdescriptionstringid 98' },
      ]),
    );
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    await writeFile(
      join(dir, 'text', 'pol', 'strings.ini'),
      rawBytes('[text]\nstringn 99 "Samotnia"\nstringn 98 "Opis"\n'),
    );
    await shipBaseMaps({ data: game }, out, TABLES);
    const meta = await metaOf('tutorial_002');
    expect(meta).toMatchObject({ title: { pol: 'Samotnia' }, description: { pol: 'Opis' } });
  });

  it('falls back to the encrypted strings.cif when no strings.ini exists (re-decoded to CP1250)', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    // 0xB3/0xEA are ł/ę in CP1250 - the .cif seam decodes latin1, the stage re-decodes for display.
    await writeFile(
      join(dir, 'text', 'pol', 'strings.cif'),
      buildStringCif([
        { level: 1, text: 'text' },
        { level: 2, text: 'stringn 0 "B\xb3\xeakit"' },
        { level: 2, text: 'stringn 1 "Opis"' },
      ]),
    );
    await shipBaseMaps({ data: game }, out, TABLES);
    const meta = await metaOf('tutorial_002');
    expect(meta).toMatchObject({ title: { pol: 'Błękit' }, description: { pol: 'Opis' } });
  });

  it('prefers the readable strings.ini over a sibling strings.cif (golden rule 4)', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    await writeFile(join(dir, 'text', 'pol', 'strings.ini'), rawBytes('[text]\nstringn 0 "Readable"\n'));
    await writeFile(
      join(dir, 'text', 'pol', 'strings.cif'),
      buildStringCif([
        { level: 1, text: 'text' },
        { level: 2, text: 'stringn 0 "Encrypted"' },
      ]),
    );
    await shipBaseMaps({ data: game }, out, TABLES);
    const meta = await metaOf('tutorial_002');
    expect(meta).toMatchObject({ title: { pol: 'Readable' } });
  });

  it('resolves the string ids from a readable misc.inc header before the encrypted map.cif', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    // misc.inc says 99/98 (the real corpus carries ~25 such headers); the map.cif disagrees - the
    // readable header must win (golden rule 4).
    await writeFile(
      join(dir, 'misc.inc'),
      rawBytes('[misc_mapname]\nmapnamestringid 99\nmapdescriptionstringid 98\n'),
    );
    await writeFile(
      join(dir, 'map.cif'),
      buildStringCif([
        { level: 1, text: 'logiccontrol' },
        { level: 2, text: 'mapsize 2 1' },
        { level: 2, text: 'mapguid 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16' },
        { level: 1, text: 'misc_mapname' },
        { level: 2, text: 'mapnamestringid 0' },
        { level: 2, text: 'mapdescriptionstringid 1' },
      ]),
    );
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    await writeFile(
      join(dir, 'text', 'pol', 'strings.ini'),
      rawBytes('[text]\nstringn 0 "Zero"\nstringn 1 "Jeden"\nstringn 99 "Wlasciwa"\nstringn 98 "Opis99"\n'),
    );
    await shipBaseMaps({ data: game }, out, TABLES);
    const meta = await metaOf('tutorial_002');
    expect(meta).toMatchObject({ title: { pol: 'Wlasciwa' }, description: { pol: 'Opis99' } });
  });

  it('removes stale metadata strings when a re-run no longer finds strings', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    await writeFile(join(dir, 'text', 'pol', 'strings.ini'), rawBytes('[text]\nstringn 0 "Nazwa"\n'));
    await shipBaseMaps({ data: game }, out, TABLES);
    await readFile(join(out, 'maps', 'tutorial_002.meta.json')); // emitted on the first run
    await rm(join(dir, 'text'), { recursive: true, force: true });
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.find((d) => d.id === 'tutorial_002')).toBeDefined();
    expect((await metaOf('tutorial_002')).title).toEqual({ pol: 'tutorial_002' });
  });

  it('emits the texts document per text id, and empties it when the text folder goes', async () => {
    const dir = join(game, 'maps/community', 'tutorial_002');
    await mkdir(join(dir, 'text', 'pol'), { recursive: true });
    await mkdir(join(dir, 'text', 'eng'), { recursive: true });
    await writeFile(
      join(dir, 'text', 'pol', 'strings.ini'),
      rawBytes('[text]\nstringn 0 "Nazwa"\nstringn 12 "Zaplac danine"\n'),
    );
    await writeFile(
      join(dir, 'text', 'eng', 'strings.ini'),
      rawBytes('[text]\nstringn 0 "Name"\nstringn 12 "Pay the tribute"\n'),
    );
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.find((d) => d.id === 'tutorial_002')).toMatchObject({ strings: true });
    const texts = async () =>
      TextsDocument.parse(JSON.parse(await readFile(join(out, 'maps', 'tutorial_002.texts.json'), 'utf8')))
        .texts;
    expect(await texts()).toEqual({
      t0: { pol: 'Nazwa', eng: 'Name' },
      t12: { pol: 'Zaplac danine', eng: 'Pay the tribute' },
    });
    await rm(join(dir, 'text'), { recursive: true, force: true });
    const rerun = await shipBaseMaps({ data: game }, out, TABLES);
    expect(rerun.find((d) => d.id === 'tutorial_002')).toMatchObject({ strings: false });
    expect(await texts()).toEqual({});
  });

  it('ships the later of a same-id twin whole within one run, none of the earlier`s assets', async () => {
    // `tutorial-002` slugs to the same id and sorts first (`-` < `_`); it carries a menu picture,
    // the winning `tutorial_002` does not, so the winner must clear the twin's picture asset.
    const twin = join(game, 'maps/community', 'tutorial-002');
    await mkdir(join(twin, 'minimap'), { recursive: true });
    await writeFile(join(twin, 'map.dat'), groundedMapDat(1, 1, [2, 2, 2, 2]));
    await writeFile(
      join(twin, 'minimap', 'minimap.pcx'),
      encodePcx({ width: 2, height: 1, pixels: Uint8Array.from([1, 2]), palette: rampPalette() }),
    );
    const done = await shipBaseMaps({ data: game }, out, TABLES);
    expect(done.map((d) => d.id)).toEqual(['forteca', 'tutorial_002']);
    expect((await metaOf('tutorial_002')).origin).toEqual({
      kind: 'original',
      folder: 'maps/community/tutorial_002',
    });
    const files = await readdir(join(out, 'maps'));
    expect(files.filter((name) => name.startsWith('tutorial_002.asset-'))).toEqual([]);
  });
});
