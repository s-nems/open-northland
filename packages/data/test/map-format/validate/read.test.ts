import { describe, expect, it } from 'vitest';
import { MAX_EDITOR_DOCUMENT_BYTES } from '../../../src/map-format/files.js';
import { validateMap } from '../../../src/map-format/validate/validate.js';
import { briefing, draft, filesOf, MAP, meta, NAMES, refusalsOf, strings, subMap } from './fixture.js';

const MIB = 1024 * 1024;
const twoSubMaps = meta({
  subMaps: [
    { id: 's1', title: { pol: 'Jaskinia' } },
    { id: 's2', title: { pol: 'Wyspa' } },
  ],
});

describe('size stage', () => {
  it('caps a recording below a picture', () => {
    const bytes = new Uint8Array(MIB + MIB / 2 + 1);
    const assets = (type: 'image/png' | 'audio/ogg') => ({ '00000000000000aa': { type, bytes } });
    expect(refusalsOf(draft({ assets: assets('audio/ogg') }))).toEqual(['size.assetTooLarge @ ']);
    expect(refusalsOf(draft({ assets: assets('image/png') }))).toEqual([]);
  });

  it('counts the documents of the map and its sub-maps together, in UTF-8 bytes', () => {
    // Twelve million three-byte characters in each of two documents: 24 million characters, 72 MB.
    const text = '€'.repeat(12_000_000);
    const files = {
      copy: 'whole',
      documents: { briefing: text },
      subMaps: new Map([['s1', { strings: text }]]),
      assets: null,
    } as const;
    expect(validateMap(files, NAMES)).toMatchObject({
      ok: false,
      stage: 'size',
      refusals: [{ reason: 'size.documentsTooLarge', params: { bytes: 72_000_000, max: 64 * MIB } }],
    });
  });

  it("caps the editor's document on its own, apart from the documents the game reads", () => {
    const files = (bytes: number) => ({ ...filesOf(draft()), editor: 'x'.repeat(bytes) });
    expect(validateMap(files(MAX_EDITOR_DOCUMENT_BYTES), NAMES).ok).toBe(true);
    const max = MAX_EDITOR_DOCUMENT_BYTES;
    expect(validateMap(files(max + 1), NAMES)).toMatchObject({
      ok: false,
      stage: 'size',
      refusals: [{ reason: 'size.editorDocumentTooLarge', params: { bytes: max + 1, max } }],
    });
  });
});

describe('parse and header stage', () => {
  it('needs all five documents of the main map', () => {
    expect(refusalsOf(draft({ briefing: undefined }))).toEqual(['parse.missingDocument @ briefing']);
  });

  it('refuses a document read as another document, of another map or of another sub-map', () => {
    expect(refusalsOf(draft({ briefing: strings() }))).toEqual(['parse.wrongDocument @ briefing']);
    const other = { ...strings(), header: { ...strings().header, map: 'kraina_lodu' } };
    expect(refusalsOf(draft({ strings: other }))).toEqual(['parse.wrongMap @ strings']);
    expect(refusalsOf(draft({ strings: strings({}, 's1') }))).toEqual(['parse.wrongSubMap @ strings']);
    const swapped = { s1: subMap('s1', { briefing: briefing([], 's2') }), s2: subMap('s2') };
    expect(refusalsOf(draft({ meta: twoSubMaps, subMaps: swapped }))).toEqual([
      'parse.wrongSubMap @ s1/briefing',
    ]);
  });

  it('refuses a document without a header it can place', () => {
    expect(refusalsOf(draft({ strings: { texts: {} } }))).toEqual(['parse.unreadableHeader @ strings']);
    expect(refusalsOf(draft({ strings: '[1, 2]' }))).toEqual(['parse.unreadableHeader @ strings']);
  });

  it('takes sub-map files exactly for the sub-maps the meta document lists', () => {
    const both = { s1: subMap('s1'), s2: subMap('s2') };
    expect(refusalsOf(draft({ meta: twoSubMaps, subMaps: both }))).toEqual([]);
    const { script: _script, ...withoutScript } = subMap('s2');
    expect(refusalsOf(draft({ meta: twoSubMaps, subMaps: { s1: subMap('s1'), s2: withoutScript } }))).toEqual(
      ['parse.missingDocument @ s2/script'],
    );
    expect(refusalsOf(draft({ meta: twoSubMaps, subMaps: { s2: subMap('s2') } }))).toEqual(
      ['terrain', 'script', 'strings', 'briefing'].map(
        (document) => `parse.missingDocument @ s1/${document}`,
      ),
    );
    expect(refusalsOf(draft({ subMaps: { s1: subMap('s1') } }))).toEqual(['parse.unlistedSubMap @ s1']);
  });
});

describe('version stage', () => {
  const saved = { release: '2.4.0', at: '2031-01-01T00:00:00Z' };
  /** A meta document as a later format might write it: more header fields, another id form, other
   *  fields and shapes; only the version envelope is as every format keeps it. */
  const fromTheFuture = {
    header: { document: 'meta', format: 3, map: 'Dolina Wschodnia', container: 2 },
    identity: { id: MAP, saved, lineage: ['a', 'b'] },
    title: { pol: 'Dolina', epo: 'Valo' },
    subMaps: 'none',
  };
  const newerBy = (files: Parameters<typeof validateMap>[0]) => {
    const read = validateMap(files, NAMES);
    return read.ok ? null : read.refusals.map(({ reason, params }) => ({ reason, params }));
  };
  const NEWER = [{ reason: 'version.newer', params: { format: 3, release: '2.4.0' } }];

  it('names the release that saved a map of a newer format, whatever else its files hold', () => {
    const { briefing: _briefing, ...withoutBriefing } = draft({ meta: fromTheFuture });
    expect(newerBy(filesOf(withoutBriefing as Parameters<typeof filesOf>[0]))).toEqual(NEWER);
    expect(newerBy(filesOf(draft({ meta: fromTheFuture, strings: '{"header":', script: 12 })))).toEqual(
      NEWER,
    );
    const large = new Uint8Array(3 * MIB);
    const assets = { '00000000000000aa': { type: 'image/png', bytes: large } } as const;
    expect(newerBy(filesOf(draft({ meta: fromTheFuture, assets })))).toEqual(NEWER);
    expect(
      newerBy({ copy: 'room', documents: { meta: JSON.stringify(fromTheFuture) }, assets: null }),
    ).toEqual(NEWER);
  });

  it('tells a newer map by any document, and one that names no release without one', () => {
    const newer = { ...strings(), header: { ...strings().header, format: 2 } };
    expect(newerBy(filesOf(draft({ strings: newer })))).toEqual([
      { reason: 'version.newer', params: { format: 2, release: '0.9.0' } },
    ]);
    const unnamed = { header: { format: 4 } };
    expect(newerBy(filesOf(draft({ meta: unnamed })))).toEqual([
      { reason: 'version.newer', params: { format: 4, release: '' } },
    ]);
  });
});
