import { describe, expect, it } from 'vitest';
import { BriefingDocument } from '../../src/map-format/briefing.js';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import { MetaDocument } from '../../src/map-format/meta.js';
import { StringsDocument } from '../../src/map-format/strings.js';

const MAP = 'magiczny_las';
const VOICE = '0123456789abcdef';
const OTHER_VOICE = 'fedcba9876543210';

/** The same value with the keys of every object in reverse order. */
function reversed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversed);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, entry]) => [key, reversed(entry)]),
  );
}

describe('canonical writer', () => {
  it('writes keys in declared order and records by number and language, whatever the key order', () => {
    const strings = StringsDocument.parse({
      texts: { t10: { eng: 'Ten', pol: 'Dziesięć' }, t9: { ger: 'Neun', pol: 'Dziewięć' } },
      header: { map: MAP, format: 1, document: 'strings' },
    });
    const reordered = StringsDocument.parse({
      header: { document: 'strings', format: 1, map: MAP },
      texts: { t9: { pol: 'Dziewięć', ger: 'Neun' }, t10: { pol: 'Dziesięć', eng: 'Ten' } },
    });
    expect(writeMapDocument(StringsDocument, strings)).toBe(
      '{"header":{"document":"strings","format":1,"map":"magiczny_las"},' +
        '"texts":{"t9":{"pol":"Dziewięć","ger":"Neun"},"t10":{"pol":"Dziesięć","eng":"Ten"}}}',
    );
    expect(writeMapDocument(StringsDocument, reordered)).toBe(writeMapDocument(StringsDocument, strings));

    const page = (voices: object) =>
      BriefingDocument.parse({
        header: { document: 'briefing', format: 1, map: MAP, subMap: 's1' },
        pages: [{ converted: {}, voices, label: 'Strona 3', id: 'pg3' }],
      });
    const briefing = page({ eng: { '12': OTHER_VOICE }, pol: { '12': VOICE, '3': OTHER_VOICE } });
    expect(writeMapDocument(BriefingDocument, briefing)).toBe(
      '{"header":{"document":"briefing","format":1,"map":"magiczny_las","subMap":"s1"},' +
        `"pages":[{"id":"pg3","label":"Strona 3","converted":{},"voices":{"pol":{"3":"${OTHER_VOICE}","12":"${VOICE}"},"eng":{"12":"${OTHER_VOICE}"}}}]}`,
    );
    const reorderedBriefing = page({ pol: { '3': OTHER_VOICE, '12': VOICE }, eng: { '12': OTHER_VOICE } });
    expect(writeMapDocument(BriefingDocument, reorderedBriefing)).toBe(
      writeMapDocument(BriefingDocument, briefing),
    );
  });

  it('writes the members of a union in the order their own option declares', () => {
    const meta = MetaDocument.parse({
      header: { document: 'meta', format: 1, map: MAP },
      identity: {
        id: MAP,
        revision: 1,
        created: { release: '0.9.0', at: '2026-11-01T10:00:00Z' },
        saved: { release: '0.9.0', at: '2026-11-01T10:00:00Z' },
      },
      title: { pol: 'Magiczny las' },
      language: 'pol',
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      checkedAgainst: { pack: 'ab'.repeat(32) },
      origin: { kind: 'original', folder: 'maps/magiczny_las', copyOf: 'kraina_lodu' },
      listing: { types: ['singlePlayer'] },
      subMaps: [],
      assets: [
        { id: VOICE, type: 'image/png', bytes: 2048, width: 318, height: 230 },
        { id: OTHER_VOICE, type: 'audio/ogg', bytes: 4096 },
      ],
      intended: [],
    });
    const text = writeMapDocument(MetaDocument, meta);
    expect(text).toContain(
      '"origin":{"kind":"original","folder":"maps/magiczny_las","copyOf":"kraina_lodu"}',
    );
    expect(text).toContain(
      `"assets":[{"id":"${VOICE}","type":"image/png","bytes":2048,"width":318,"height":230},` +
        `{"id":"${OTHER_VOICE}","type":"audio/ogg","bytes":4096}]`,
    );
    expect(writeMapDocument(MetaDocument, MetaDocument.parse(reversed(meta)))).toBe(text);
  });
});
