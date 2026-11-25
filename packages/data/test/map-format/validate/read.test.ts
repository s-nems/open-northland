import { describe, expect, it } from 'vitest';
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
  it('names the release that saved a map of a newer format, whatever else its meta document holds', () => {
    const newer = (document: { header: object }) => ({
      ...document,
      header: { ...document.header, format: 3 },
    });
    const saved = { release: '2.4.0', at: '2031-01-01T00:00:00Z' };
    const fromTheFuture = {
      header: { document: 'meta', format: 3, map: MAP },
      identity: { id: MAP, saved, lineage: ['a', 'b'] },
      title: { pol: 'Dolina', epo: 'Valo' },
      subMaps: 'none',
    };
    const result = validateMap(filesOf(draft({ meta: fromTheFuture, strings: newer(strings()) })), NAMES);
    expect(result).toMatchObject({
      ok: false,
      stage: 'version',
      refusals: [{ reason: 'version.newer', params: { format: 3, release: '2.4.0' } }],
    });
  });
});
