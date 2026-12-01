import { describe, expect, it } from 'vitest';
import { BriefingDocument } from '../../src/map-format/briefing.js';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import { MetaDocument } from '../../src/map-format/meta.js';
import { StringsDocument } from '../../src/map-format/strings.js';
import { reversed } from './reversed.js';

const MAP = 'magiczny_las';
const VOICE = '0123456789abcdef';
const OTHER_VOICE = 'fedcba9876543210';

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

    const page = (converted: object) =>
      BriefingDocument.parse({
        header: { document: 'briefing', format: 1, map: MAP, subMap: 's1' },
        pages: [{ converted, label: 'Strona 3', id: 'pg3' }],
      });
    const briefing = page({
      eng: [{ asset: OTHER_VOICE, kind: 'voice' }],
      pol: [{ asset: VOICE, kind: 'voice' }],
    });
    expect(writeMapDocument(BriefingDocument, briefing)).toBe(
      '{"header":{"document":"briefing","format":1,"map":"magiczny_las","subMap":"s1"},' +
        `"pages":[{"id":"pg3","label":"Strona 3","converted":{"pol":[{"kind":"voice","asset":"${VOICE}"}],"eng":[{"kind":"voice","asset":"${OTHER_VOICE}"}]}}]}`,
    );
    const reorderedBriefing = page({
      pol: [{ kind: 'voice', asset: VOICE }],
      eng: [{ kind: 'voice', asset: OTHER_VOICE }],
    });
    expect(writeMapDocument(BriefingDocument, reorderedBriefing)).toBe(
      writeMapDocument(BriefingDocument, briefing),
    );
  });

  it('writes the members of a union in the order their own option declares', () => {
    const meta = MetaDocument.parse({
      header: { document: 'meta', format: 1, map: MAP },
      identity: { id: MAP, revision: 1 },
      title: { pol: 'Magiczny las' },
      language: 'pol',
      kind: 'scenario',
      ending: { choice: 'ownRules' },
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
