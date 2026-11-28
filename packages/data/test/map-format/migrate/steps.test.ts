import { describe, expect, it } from 'vitest';
import { migratedMap, readsMapFormat } from '../../../src/map-format/migrate/steps.js';
import { readDocuments } from '../../../src/map-format/validate/read.js';
import { validateMap } from '../../../src/map-format/validate/validate.js';
import { MAP_FORMAT_VERSION } from '../../../src/map-format/version.js';
import { draft, filesOf, meta, NAMES, strings, subMap } from '../validate/fixture.js';

/** `document` as written in format `format`. */
const inFormat = <Doc extends { readonly header: object }>(document: Doc, format: number): Doc => ({
  ...document,
  header: { ...document.header, format },
});

describe('the migration chain', () => {
  it('passes a map of the current version through as it was read', () => {
    const map = draft({ meta: meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }) });
    const read = readDocuments(filesOf({ ...map, subMaps: { s1: subMap('s1') } }));
    if (!('main' in read)) throw new Error('the draft does not read');
    expect(migratedMap(read)).toBe(read);
    expect(validateMap(filesOf(draft()), NAMES).ok).toBe(true);
    expect(readsMapFormat(MAP_FORMAT_VERSION)).toBe(true);
  });

  it('refuses a version no release wrote, older or newer', () => {
    const older = validateMap(filesOf(draft({ strings: inFormat(strings(), 0) })), NAMES);
    expect(older).toMatchObject({
      ok: false,
      stage: 'parse',
      refusals: [{ reason: 'parse.unreadableHeader' }],
    });
    const newer = validateMap(
      filesOf(draft({ strings: inFormat(strings(), MAP_FORMAT_VERSION + 1) })),
      NAMES,
    );
    expect(newer).toMatchObject({ ok: false, stage: 'version' });
    expect(readsMapFormat(0)).toBe(false);
    expect(readsMapFormat(MAP_FORMAT_VERSION + 1)).toBe(false);
  });
});
