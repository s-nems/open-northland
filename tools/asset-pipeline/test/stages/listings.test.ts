import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BOB_ATLASES_PATH,
  BobsIndex,
  bobAtlasSet,
  CampaignIndex,
  encodeAtlasGeometry,
  MapsIndex,
} from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileWithParents } from '../../src/files.js';
import {
  BOBS_INDEX_FILE,
  bobsIndexEntries,
  CAMPAIGNS_INDEX_FILE,
  MAPS_INDEX_FILE,
  mapsIndexEntries,
  scriptLiftReports,
  writeListings,
} from '../../src/stages/listings.js';
import type { MapDatConversion } from '../../src/stages/maps/index.js';
import { makeTempDir, type TempDir } from '../support/game-tree.js';

let tmp: TempDir;
let out: string;

beforeEach(async () => {
  tmp = await makeTempDir('listings');
  out = join(tmp.path, 'out');
});

afterEach(() => tmp.cleanup());

/** Writes a `bobs/atlases.json` naming each stem's sheet, and the sheet files that exist. */
async function outputWith(
  manifests: Readonly<Record<string, string>>,
  sheets: readonly string[],
): Promise<void> {
  const geometry = encodeAtlasGeometry({ width: 0, height: 0, frames: [] });
  const set = bobAtlasSet(
    Object.entries(manifests).map(([stem, image]) => [stem, { sheet: { image }, geometry }]),
  );
  await writeFileWithParents(join(out, BOB_ATLASES_PATH), JSON.stringify(set));
  for (const sheet of sheets) await writeFileWithParents(join(out, 'bobs', sheet), Uint8Array.of(1));
}

/** The hex digits of a SHA-256. */
const SHA256_HEX_DIGITS = 64;
/** A fingerprint the listing copies through; its value is the map stage's business. */
const FINGERPRINT = 'f'.repeat(SHA256_HEX_DIGITS);
/** The lift report of a map without a script. */
const NO_REPORT = {
  sourceUnits: 0,
  untypedLines: {},
  resolvedLines: [],
  lost: {},
  dropped: {},
  changed: {},
};

function converted(id: string, extra: Partial<MapDatConversion> = {}): MapDatConversion {
  return {
    id,
    index: { id, fingerprint: FINGERPRINT, minimap: false },
    width: 2,
    height: 2,
    output: `maps/${id}.json`,
    scriptReport: NO_REPORT,
    briefing: false,
    strings: false,
    unknownStaticVerbs: [],
    datDigest: FINGERPRINT,
    overlays: [],
    ...extra,
  };
}

describe('mapsIndexEntries', () => {
  it('sorts by id and lets the last row of a repeated id win, like its files did', () => {
    const row = (id: string, name?: string) => ({
      id,
      fingerprint: FINGERPRINT,
      minimap: false,
      ...(name === undefined ? {} : { name: { eng: name } }),
    });
    const entries = mapsIndexEntries([row('zeta'), row('alpha', 'First'), row('alpha', 'Second')]);
    expect(entries.map((entry) => [entry.id, entry.name])).toEqual([
      ['alpha', { eng: 'Second' }],
      ['zeta', undefined],
    ]);
  });
});

describe('bobsIndexEntries', () => {
  it('lists viewable RGBA atlases split into base + variant, sorted', async () => {
    await outputWith(
      {
        'ls_trees.tree_cypress01': 'a.webp',
        'ls_trees.tree_cypress02': 'a.webp',
        'ls_gui_window.iconsleft': 'b.webp',
      },
      ['a.webp', 'b.webp'],
    );
    expect(await bobsIndexEntries(out)).toEqual([
      { stem: 'ls_gui_window.iconsleft', image: 'b.webp', base: 'ls_gui_window', variant: 'iconsleft' },
      { stem: 'ls_trees.tree_cypress01', image: 'a.webp', base: 'ls_trees', variant: 'tree_cypress01' },
      { stem: 'ls_trees.tree_cypress02', image: 'a.webp', base: 'ls_trees', variant: 'tree_cypress02' },
    ]);
  });

  it('skips .indexed sheets (index-in-red, not viewable) and atlases whose sheet is missing', async () => {
    await outputWith({ 'ls_gui_window.indexed': 'a.webp', 'ls_goods.goods01': 'b.webp' }, ['a.webp']);
    expect(await bobsIndexEntries(out)).toEqual([]);
  });
});

describe('scriptLiftReports', () => {
  it('gives the import report of each script by the name its documents are served by, ascending', () => {
    const counted = { ...NO_REPORT, sourceUnits: 4, dropped: { unitOffMap: 1 } };
    const reports = scriptLiftReports(
      [converted('zamek', { scriptReport: counted }), converted('arena'), converted('loch')],
      new Map([['loch', { mapId: 'zamek', subMap: 's1' as const }]]),
    );
    expect(Object.entries(reports)).toEqual([
      ['arena', NO_REPORT],
      ['zamek', counted],
      ['zamek.sub-s1', NO_REPORT],
    ]);
  });
});

describe('writeListings', () => {
  it('writes every listing at the content root in the shapes the app parses', async () => {
    await outputWith({ 'body.bear01': 'a.webp' }, ['a.webp']);
    await writeListings(out, [converted('arena').index], CampaignIndex.parse({ version: 3, campaigns: [] }));
    const maps = MapsIndex.parse(JSON.parse(await readFile(join(out, MAPS_INDEX_FILE), 'utf8')));
    const bobs = BobsIndex.parse(JSON.parse(await readFile(join(out, BOBS_INDEX_FILE), 'utf8')));
    const campaigns = CampaignIndex.parse(
      JSON.parse(await readFile(join(out, CAMPAIGNS_INDEX_FILE), 'utf8')),
    );
    expect(maps.map((entry) => entry.id)).toEqual(['arena']);
    expect(bobs).toEqual([{ stem: 'body.bear01', image: 'a.webp', base: 'body', variant: 'bear01' }]);
    expect(campaigns).toEqual({ version: 3, campaigns: [] });
  });
});
