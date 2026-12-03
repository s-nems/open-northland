import { describe, expect, it } from 'vitest';
import { writeMapDocument } from '../src/canonical.js';
import { MAP_DOCUMENT_SUFFIXES, type MapFileSuffix } from '../src/files.js';
import { mapRulesFingerprint } from '../src/fingerprint.js';
import { MetaDocument } from '../src/meta.js';
import { ScriptDocument } from '../src/script/document.js';
import { decodeTerrain } from '../src/terrain/decoded.js';
import { TerrainDocument } from '../src/terrain/document.js';
import { BriefingDocument } from '../src/texts/briefing.js';
import { TextsDocument } from '../src/texts/document.js';
import { MAP_FORMAT_VERSION } from '../src/version.js';
import { reversed } from './reversed.js';
import { committedMap } from './support/committed-map.js';

const MAP = 'magiczny_las';
const VOICE = '0123456789abcdef';
const OTHER_VOICE = 'fedcba9876543210';
const SCRIPT_SUFFIX = MAP_DOCUMENT_SUFFIXES.script;
const TERRAIN_SUFFIX = MAP_DOCUMENT_SUFFIXES.terrain;

/** The text of the committed map's document stored under `suffix`. */
function committedText(suffix: MapFileSuffix): string {
  const text = committedMap().texts.get(suffix);
  if (text === undefined) throw new Error(`the committed map holds no ${suffix}`);
  return text;
}

describe('canonical writer', () => {
  it('writes keys in declared order and records by number and language, whatever the key order', () => {
    const document = TextsDocument.parse({
      texts: { t10: { eng: 'Ten', pol: 'Dziesięć' }, t9: { ger: 'Neun', pol: 'Dziewięć' } },
      header: { map: MAP, format: MAP_FORMAT_VERSION, document: 'texts' },
    });
    const reordered = TextsDocument.parse({
      header: { document: 'texts', format: MAP_FORMAT_VERSION, map: MAP },
      texts: { t9: { pol: 'Dziewięć', ger: 'Neun' }, t10: { pol: 'Dziesięć', eng: 'Ten' } },
    });
    expect(writeMapDocument(TextsDocument, document)).toBe(
      '{\n"header":{"document":"texts","format":1,"map":"magiczny_las"},' +
        '\n"texts":{\n"t9":{"pol":"Dziewięć","ger":"Neun"},\n"t10":{"pol":"Dziesięć","eng":"Ten"}}\n}',
    );
    expect(writeMapDocument(TextsDocument, reordered)).toBe(writeMapDocument(TextsDocument, document));

    const page = (converted: object) =>
      BriefingDocument.parse({
        header: { document: 'briefing', format: MAP_FORMAT_VERSION, map: MAP, subMap: 's1' },
        pages: [{ converted, label: 'Strona 3', id: 'pg3' }],
      });
    const briefing = page({
      eng: [{ asset: OTHER_VOICE, kind: 'voice' }],
      pol: [{ asset: VOICE, kind: 'voice' }],
    });
    expect(writeMapDocument(BriefingDocument, briefing)).toBe(
      '{\n"header":{"document":"briefing","format":1,"map":"magiczny_las","subMap":"s1"},' +
        `\n"pages":[\n{"id":"pg3","label":"Strona 3","converted":{"pol":[{"kind":"voice","asset":"${VOICE}"}],"eng":[{"kind":"voice","asset":"${OTHER_VOICE}"}]}}]\n}`,
    );
    const reorderedBriefing = page({
      pol: [{ kind: 'voice', asset: VOICE }],
      eng: [{ kind: 'voice', asset: OTHER_VOICE }],
    });
    expect(writeMapDocument(BriefingDocument, reorderedBriefing)).toBe(
      writeMapDocument(BriefingDocument, briefing),
    );
  });

  it('writes the menu lists and the seats a mechanic names in one order, whatever order they are read in', () => {
    const meta = JSON.parse(committedText(MAP_DOCUMENT_SUFFIXES.meta));
    const script = JSON.parse(committedText(SCRIPT_SUFFIX));
    expect(meta.listing.types.length).toBeGreaterThan(1);
    expect(script.modules.gearSchedule.seats.length).toBeGreaterThan(1);
    meta.listing.types.reverse();
    script.modules.gearSchedule.seats.reverse();
    script.modules.deathDrops.withheldSeats.reverse();
    expect(writeMapDocument(MetaDocument, MetaDocument.parse(meta))).toBe(
      committedText(MAP_DOCUMENT_SUFFIXES.meta),
    );
    expect(writeMapDocument(ScriptDocument, ScriptDocument.parse(script))).toBe(committedText(SCRIPT_SUFFIX));
  });

  it('writes the members of a union in the order their own option declares', () => {
    const meta = MetaDocument.parse({
      header: { document: 'meta', format: MAP_FORMAT_VERSION, map: MAP },
      identity: { revision: 1 },
      title: { pol: 'Magiczny las' },
      language: 'pol',
      origin: { kind: 'original', folder: 'maps/magiczny_las', copyOf: { revision: 2, map: 'kraina_lodu' } },
      listing: { types: ['singlePlayer'] },
      subMaps: [],
      assets: [
        { id: VOICE, type: 'image/png', bytes: 2048, width: 318, height: 230 },
        { id: OTHER_VOICE, type: 'audio/ogg', bytes: 4096 },
      ],
    });
    const text = writeMapDocument(MetaDocument, meta);
    expect(text).toContain(
      '"origin":{"kind":"original","folder":"maps/magiczny_las","copyOf":{"map":"kraina_lodu","revision":2}}',
    );
    expect(text).toContain(
      `"assets":[\n{"id":"${VOICE}","type":"image/png","bytes":2048,"width":318,"height":230},` +
        `\n{"id":"${OTHER_VOICE}","type":"audio/ogg","bytes":4096}]`,
    );
    expect(writeMapDocument(MetaDocument, MetaDocument.parse(reversed(meta)))).toBe(text);
  });
  it('sets each top-level key and each entry of a named list on a line of its own, wherever it stands', () => {
    const text = committedText(SCRIPT_SUFFIX);
    const script = ScriptDocument.parse(JSON.parse(text));
    const lines = text.split('\n');
    expect(lines[0]).toBe('{');
    expect(lines.at(-1)).toBe('}');
    const starts = (prefix: string) => lines.filter((line) => line.startsWith(prefix)).length;
    expect(starts('"header":')).toBe(1);
    expect(starts('"units":[')).toBe(1);
    expect(starts('{"id":"u')).toBe(script.units.length);
    expect(starts('{"id":"p') + starts('{"id":"a') + starts('{"id":"sq')).toBe(script.places.length);
    expect(starts('{"id":"g')).toBe(script.groups.length);
    const rules = script.folders.flatMap((folder) => folder.rules);
    expect(starts('{"id":"r')).toBe(rules.length);
    expect(lines.filter((line) => line.includes('"rules":[')).length).toBe(script.folders.length);
  });

  it('reads any layout and writes it back byte for byte, its fingerprint unchanged', () => {
    const text = committedText(SCRIPT_SUFFIX);
    const terrain = decodeTerrain(TerrainDocument.parse(JSON.parse(committedText(TERRAIN_SUFFIX))));
    const read = (layout: string) => ScriptDocument.parse(JSON.parse(layout));
    const spread = JSON.stringify(JSON.parse(text), null, 2);
    expect(writeMapDocument(ScriptDocument, read(text))).toBe(text);
    expect(writeMapDocument(ScriptDocument, read(spread))).toBe(text);
    const rules = (layout: string) => mapRulesFingerprint({ terrain, script: read(layout) });
    expect(rules(spread)).toBe(rules(text));
    expect(rules(JSON.stringify(JSON.parse(text)))).toBe(rules(text));
  });
});
