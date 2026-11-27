import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mapOverlayFileId } from '@open-northland/data';
import { afterEach, describe, expect, it } from 'vitest';
import type { GermanCorrections } from '../../src/import/corrected-keys.js';
import { importMaps } from '../../src/import/maps.js';
import type { PackMap } from '../../src/pack-text.js';

const MD5 = '0123456789abcdef0123456789abcdef';
const DAT = 'f'.repeat(64);
const NO_CORRECTIONS: GermanCorrections = {
  tables: new Map(),
  mapStrings: new Map(),
  briefingLines: new Map(),
  overlays: new Map(),
};

/** A localization XML with one string, in the shape the localization repository writes. */
function xml(id: string, german: string, chinese: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<localization version="1.3" map_id="${id}" export_map_id="${id}" map_md5="${MD5}" IsC2M="false" deprecated="false">
  <languages>
    <language code="CHN" alias="l10" encoding="GB2312" fix_1251="true" base="false" />
    <language code="ger" alias="ger" encoding="windows-1252" fix_1251="false" base="false" />
    <language code="l11" alias="l11" encoding="utf-8" fix_1251="false" base="false" />
  </languages>
  <strings>
    <string id="0">
      <text lang="CHN">${chinese}</text>
      <text lang="ger">${german}</text>
      <text lang="l11">${chinese}</text>
    </string>
  </strings>
  <briefings />
</localization>`;
}

function packMap(id: string, german: string): PackMap {
  return {
    folder: id,
    id,
    takesSourceLanguages: true,
    datMd5: MD5,
    text: { datDigest: DAT, languages: { ger: { strings: { 0: german }, briefings: new Map() } } },
  };
}

let root: string | undefined;
afterEach(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true });
  root = undefined;
});

async function fixture(xmls: Record<string, string>): Promise<{ source: string; translations: string }> {
  root = await mkdtemp(join(tmpdir(), 'on-import-maps-'));
  const dir = join(root, 'source', 'Localization', 'map_xml');
  await mkdir(dir, { recursive: true });
  for (const [name, body] of Object.entries(xmls)) await writeFile(join(dir, name), body);
  const translations = join(root, 'translations');
  await mkdir(join(translations, 'chs', 'maps'), { recursive: true });
  return { source: join(root, 'source'), translations };
}

const written = (files: readonly { path: string; value: unknown }[]) =>
  Object.fromEntries(
    files
      .filter((file) => file.path.startsWith('chs/'))
      .map((file) => [file.path, (file.value as { strings: Record<string, string> }).strings['0']]),
  );

describe('importMaps', () => {
  it('gives each text of one map.dat the XML that fits it', async () => {
    const { source, translations } = await fixture({
      'battle.xml': xml('battle', 'Kampf: WEITES LAND', '战斗：辽阔大地'),
      'economy.xml': xml('economy', 'Wirtschaft: WEITES LAND', '经济：辽阔大地'),
    });
    const maps = new Map([
      [
        'x',
        [packMap('land_battle', 'Kampf: WEITES LAND'), packMap('land_economy', 'Wirtschaft: WEITES LAND')],
      ],
    ]);

    const result = await importMaps(source, maps, NO_CORRECTIONS, translations);

    expect(written(result.files)).toEqual({
      [`chs/maps/${mapOverlayFileId('land_battle', DAT)}.json`]: '战斗：辽阔大地',
      [`chs/maps/${mapOverlayFileId('land_economy', DAT)}.json`]: '经济：辽阔大地',
    });
  });

  it('leaves a map to the project when its overlay has another basis, and gives the XML to the next text', async () => {
    const { source, translations } = await fixture({
      'fort.xml': xml('fort', 'DIE DUNKLE BURG', '黑暗城堡'),
    });
    const own = `chs/maps/${mapOverlayFileId('fort_mode', DAT)}.json`;
    const overlay = {
      version: 1,
      map: 'fort_mode',
      basis: { lang: 'pol', digest: 'a'.repeat(64) },
      strings: { 0: '诸神' },
    };
    await writeFile(join(translations, own), JSON.stringify(overlay));
    // The mode fits the XML better, yet the project wrote its overlay, so the base takes the XML.
    const maps = new Map([
      ['x', [packMap('fort', 'DIE DUNKLE BURG!'), packMap('fort_mode', 'DIE DUNKLE BURG')]],
    ]);

    const result = await importMaps(source, maps, NO_CORRECTIONS, translations);

    expect(Object.keys(written(result.files))).toEqual([`chs/maps/${mapOverlayFileId('fort', DAT)}.json`]);
  });
});
