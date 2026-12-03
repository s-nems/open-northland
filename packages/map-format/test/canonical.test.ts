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

/** The spaces the canonical form indents each level by. */
const INDENT = 2;
const indented = (value: unknown): string => JSON.stringify(value, null, INDENT);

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
      indented({
        header: { document: 'texts', format: MAP_FORMAT_VERSION, map: MAP },
        texts: { t9: { pol: 'Dziewięć', ger: 'Neun' }, t10: { pol: 'Dziesięć', eng: 'Ten' } },
      }),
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
      indented({
        header: { document: 'briefing', format: MAP_FORMAT_VERSION, map: MAP, subMap: 's1' },
        pages: [
          {
            id: 'pg3',
            label: 'Strona 3',
            converted: {
              pol: [{ kind: 'voice', asset: VOICE }],
              eng: [{ kind: 'voice', asset: OTHER_VOICE }],
            },
          },
        ],
      }),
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
    const written = JSON.parse(text) as { readonly origin: unknown; readonly assets: unknown };
    expect(JSON.stringify(written.origin)).toBe(
      '{"kind":"original","folder":"maps/magiczny_las","copyOf":{"map":"kraina_lodu","revision":2}}',
    );
    expect(JSON.stringify(written.assets)).toBe(
      `[{"id":"${VOICE}","type":"image/png","bytes":2048,"width":318,"height":230},` +
        `{"id":"${OTHER_VOICE}","type":"audio/ogg","bytes":4096}]`,
    );
    expect(writeMapDocument(MetaDocument, MetaDocument.parse(reversed(meta)))).toBe(text);
  });
  it('writes indented JSON and reads any layout back to it byte for byte, its fingerprint unchanged', () => {
    const text = committedText(SCRIPT_SUFFIX);
    expect(text).toBe(indented(JSON.parse(text)));
    const terrain = decodeTerrain(TerrainDocument.parse(JSON.parse(committedText(TERRAIN_SUFFIX))));
    const read = (layout: string) => ScriptDocument.parse(JSON.parse(layout));
    const compact = JSON.stringify(JSON.parse(text));
    expect(writeMapDocument(ScriptDocument, read(text))).toBe(text);
    expect(writeMapDocument(ScriptDocument, read(compact))).toBe(text);
    const rules = (layout: string) => mapRulesFingerprint({ terrain, script: read(layout) });
    expect(rules(compact)).toBe(rules(text));
  });
});
