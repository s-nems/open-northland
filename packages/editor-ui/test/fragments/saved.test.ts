import { copyRegion, fragmentCells, groundRules } from '@open-northland/editor/terrain';
import { describe, expect, it } from 'vitest';
import { CONTENT_NAMES } from '../../../editor/test/fixtures/map.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../../editor/test/support/ground.js';
import { REGION_BOX, regionMap } from '../../../editor/test/support/region-map.js';
import { STORED_STAMP } from '../../../editor/test/support/save-stamps.js';
import { fragmentName, fragmentOfZip, renamedFragmentZip, savedFragment } from '../../src/fragments/saved.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const ID = '0b0e6a3c-4f52-4c1e-9d7a-3f1c2a5b6d7e';

function saved(name: string) {
  const { model } = regionMap(RULES);
  const fragment = savedFragment(copyRegion(model.main, fragmentCells(REGION_BOX), RULES), {
    name,
    stamp: { id: ID, made: STORED_STAMP, pack: 'a'.repeat(64) },
    rules: RULES,
    language: 'pol',
    seats: model.main.script.seats,
  });
  if ('refused' in fragment) throw new Error(`refused: ${fragment.refused}`);
  return fragment;
}

describe('a saved fragment`s zip', () => {
  it('reads back as the fragment under its name, units and all', async () => {
    const { entry, zip } = saved('Wyspa');
    expect(entry).toMatchObject({ id: ID, name: 'Wyspa', columns: 16, rows: 15, size: zip.byteLength });
    const read = await fragmentOfZip(zip, RULES, CONTENT_NAMES);
    expect(read).toMatchObject({ id: ID, name: 'Wyspa', region: { columns: 16, rows: 15 } });
    expect(read?.region.units.length).toBeGreaterThan(0);
    // A read fragment saves again as a carrier of its own, as a loaded file is stored.
    if (read === null) throw new Error('the zip reads as no fragment');
    const again = savedFragment(read.region, {
      name: read.name,
      stamp: { id: ID, made: STORED_STAMP, pack: 'a'.repeat(64) },
      rules: RULES,
      language: 'pol',
      seats: read.seats,
    });
    if ('refused' in again) throw new Error(again.refused);
    const reread = await fragmentOfZip(again.zip, RULES, CONTENT_NAMES);
    expect(reread?.region.vertices).toEqual(read.region.vertices);
    expect(reread?.region.units.length).toBe(read.region.units.length);
  });

  it('takes a new name and keeps the fragment', async () => {
    const { zip } = saved('Wyspa');
    const renamed = await renamedFragmentZip(zip, 'Wyspa skarbów');
    if (renamed === null) throw new Error('the zip did not read');
    const [before, after] = [
      await fragmentOfZip(zip, RULES, CONTENT_NAMES),
      await fragmentOfZip(renamed, RULES, CONTENT_NAMES),
    ];
    expect(after?.name).toBe('Wyspa skarbów');
    expect(after?.region.vertices).toEqual(before?.region.vertices);
  });

  it('is none for bytes that are no zip of a map', async () => {
    expect(await fragmentOfZip(Uint8Array.of(1, 2, 3), RULES, CONTENT_NAMES)).toBeNull();
    expect(await renamedFragmentZip(Uint8Array.of(1, 2, 3), 'x')).toBeNull();
  });

  it('names a fragment by what was typed, trimmed, or by the fallback', () => {
    expect(fragmentName('  Wyspa ', 'Fragment')).toBe('Wyspa');
    expect(fragmentName('   ', 'Fragment')).toBe('Fragment');
  });
});
