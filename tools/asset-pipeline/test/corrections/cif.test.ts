import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ScriptDocument } from '@open-northland/data/map-format';
import { decodeCifStringArray } from '@open-northland/formats/cif';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildStringCif } from '../../../../packages/formats/test/fixtures/cif.js';
import { groundedMapDat, TABLES } from '../../../../packages/map-import/test/support/maps.js';
import { loadSourceCorrections } from '../../src/corrections.js';
import { makeTempDir, type TempDir } from '../support/game-tree.js';
import { servedScript } from '../support/served-script.js';
import { shipBaseMaps } from '../support/shipped-maps.js';

const FILE = 'maps/community/sample/map.cif';
const LINES = [
  { level: 1, text: 'MissionData' },
  { level: 2, text: 'debuginfo "lesson"' },
  { level: 2, text: 'goal "BuildHouses" 0 "work pottery 02" 1 0' },
  { level: 1, text: 'StaticObjects' },
  { level: 2, text: 'sethuman 0 "viking" "collector" 0 0 1 0' },
];
const bytes = buildStringCif(LINES);
const digest = createHash('sha256').update(bytes).digest('hex');
const edit = { line: 3, from: LINES[2]?.text, to: 'goal "GoodsGlobal" 0 "stone" 1' };

describe('decoded CIF source corrections', () => {
  let temp: TempDir;
  let data: string;
  let dir: string;
  const correction = (extra: object = {}) => ({
    reason: 'synthetic stale lesson',
    file: FILE,
    sha256: digest,
    format: 'cif',
    lines: [edit],
    ...extra,
  });
  const load = async (extra: object = {}) => {
    await writeFile(join(dir, 'lesson.json'), JSON.stringify(correction(extra)));
    return loadSourceCorrections(dir, data);
  };
  beforeEach(async () => {
    temp = await makeTempDir('cif-corrections');
    data = join(temp.path, 'data');
    dir = join(temp.path, 'corrections');
    await mkdir(join(data, 'maps/community/sample'), { recursive: true });
    await mkdir(dir);
    await writeFile(join(data, FILE), bytes);
  });
  afterEach(() => temp.cleanup());

  it('requires decoded application, preserves unrelated lines and never mutates inputs', async () => {
    const corrections = await load({ lines: [{ ...edit, to: [edit.to, 'goal "True"'] }] });
    expect(Uint8Array.from(await corrections.read(join(data, FILE)))).toEqual(bytes);
    expect(() => corrections.assertApplied()).toThrow(/never read/);
    const lines = decodeCifStringArray(bytes).lines;
    const before = structuredClone(lines);
    const changed = corrections.correctCifLines(FILE.toUpperCase(), bytes, lines);
    expect(changed).toEqual([
      ...LINES.slice(0, 2),
      { level: 2, text: edit.to },
      { level: 2, text: 'goal "True"' },
      ...LINES.slice(3),
    ]);
    expect(lines).toEqual(before);
    expect(corrections.correctCifLines('elsewhere/map.cif', bytes, lines)).toBe(lines);
    expect(() => corrections.assertApplied()).not.toThrow();
  });

  it.each([
    { sha256: '0'.repeat(64) },
    { lines: [{ ...edit, from: 'different property' }] },
    { lines: [{ line: 1, from: 'MissionData', to: 'another header' }] },
    { lines: [edit, edit] },
  ])('refuses mismatched hashes, properties, headers and overlapping edits: %j', async (extra) => {
    const corrections = await load(extra);
    expect(() => corrections.correctCifLines(FILE, bytes, LINES)).toThrow(/correction lesson/);
    expect(LINES[2]?.text).toBe(edit.from);
    expect(() => corrections.assertApplied()).toThrow();
  });

  it('removes a whole record from its header through its last line', async () => {
    const removal = { line: 1, from: 'MissionData', through: LINES[2]?.text, to: [] };
    const corrections = await load({ lines: [removal] });
    expect(corrections.correctCifLines(FILE, bytes, LINES)).toEqual(LINES.slice(3));
    expect(() => corrections.assertApplied()).not.toThrow();
  });

  it.each([
    { line: 2, from: LINES[1]?.text, through: LINES[2]?.text, to: [] },
    { line: 1, from: 'MissionData', through: LINES[1]?.text, to: [] },
    { line: 1, from: 'MissionData', through: LINES[4]?.text, to: [] },
  ])('refuses a removal that is not one whole record: %j', async (removal) => {
    const corrections = await load({ lines: [removal] });
    expect(() => corrections.correctCifLines(FILE, bytes, LINES)).toThrow(/correction lesson/);
  });

  it.each([
    { format: 'other' },
    { encoding: 'utf-8' },
    { lines: [{ ...edit, line: undefined }] },
    { lines: [{ ...edit, through: LINES[2]?.text }] },
  ])('rejects unsupported CIF edit metadata: %j', async (extra) => {
    await expect(load(extra)).rejects.toThrow(/correction lesson/);
  });

  it('feeds corrected properties to the real map conversion without rewriting source bytes', async () => {
    await writeFile(join(data, 'maps/community/sample/map.dat'), groundedMapDat(1, 1, [2, 2, 2, 2]));
    const corrections = await load();
    const [map] = await shipBaseMaps({ data, corrections }, join(temp.path, 'out'), TABLES);
    expect(map?.id).toBe('sample');
    expect((await servedScript(join(temp.path, 'out'), 'sample')).missions[0]?.goals).toEqual([
      { opcode: 'GoodsGlobal', player: 0, good: { ref: 'name', name: 'stone' }, amount: 1 },
    ]);
    const script = ScriptDocument.parse(
      JSON.parse(await readFile(join(temp.path, 'out/maps/sample.script.json'), 'utf8')),
    );
    expect(script.units.map((unit) => unit.kind)).toEqual(['person']);
    expect(Uint8Array.from(await corrections.read(join(data, FILE)))).toEqual(bytes);
    expect(() => corrections.assertApplied()).not.toThrow();
  });
});
