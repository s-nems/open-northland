import { MAP_FORMAT_VERSION, MAX_TEXT_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { buildStringCif } from '../../formats/test/fixtures/cif.js';
import { resolveMapBriefing } from '../src/briefing.js';
import { loadMapStringTables, resolveMapMeta } from '../src/meta.js';
import { decodeMapText, liftStrings, scriptFileSections } from '../src/text.js';
import { testFolder } from './support/folder.js';

const latinBytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
const LEGACY = [
  ['pol', 'WOLNO\x8c\xc6', 'WOLNOŚĆ'],
  ['ger', 'WOLNO\x8c\xc6', 'WOLNOŚĆ'],
  ['ger', '\xc4\xd6\xdc \xe4\xf6\xfc Stra\xdfe', 'ÄÖÜ äöü Straße'],
  ['eng', 'The Viking island', 'The Viking island'],
  ['rus', '\xcd\xce\xc2\xc0\xdf \xca\xc0\xd0\xd2\xc0', 'НОВАЯ КАРТА'],
  ['ita', 'Citt\xe0 e libert\xe0, per\xf2', 'Città e libertà, però'],
] as const;

describe('map text encodings', () => {
  it.each(LEGACY)('reads the %s slot consistently from plaintext and encrypted tables', (lang, raw, name) => {
    for (const form of ['ini', 'cif']) {
      const dir = testFolder();
      dir.write(
        `text/${lang}/strings.${form}`,
        form === 'ini'
          ? latinBytes(`[text]\nstring "${raw}"\n`)
          : buildStringCif([
              { level: 1, text: 'text' },
              { level: 2, text: `string "${raw}"` },
            ]),
      );
      expect(loadMapStringTables(dir.folder)[lang]?.[0]).toBe(name);
      expect(resolveMapMeta(dir.folder, undefined)?.name?.[lang]).toBe(name);
    }
  });

  it.each([
    ['pol', 'Ścieżka, łódź i źródło'],
    ['eng', 'King’s island: cœur'],
    ['ger', 'Überquerung, Bevölkerung und Straße'],
    ['rus', 'Новая карта'],
  ] as const)('reads UTF-8 metadata and briefing text in the %s slot', async (lang, text) => {
    const dir = testFolder();
    const utf8 = (value: string) => new TextEncoder().encode(value);
    dir.write(`text/${lang}/strings.ini`, utf8(`[text]\nstring "${text}"\n`));
    dir.write(`text/${lang}/briefings/briefings.txt`, utf8(`[blockstart:500]\n${text}\n[blockend:500]\n`));
    dir.write(`text/${lang}/briefings/0500.hlt`, utf8(`<include:$local$\\briefings.txt,500,1>\n${text}`));
    expect(resolveMapMeta(dir.folder, undefined)?.name?.[lang]).toBe(text);
    const briefing = await resolveMapBriefing(dir.folder, [500]);
    const blocks = briefing?.pages[lang]?.['500'];
    expect(
      blocks
        ?.filter((block) => block.kind === 'text')
        .map((block) => block.text)
        .join(' '),
    ).toBe(`${text}\n${text}`);
  });

  it('uses the same legacy Latin codepage for German-slot briefing bodies and page titles', async () => {
    const dir = testFolder();
    dir.write(
      'text/ger/briefings/briefings.txt',
      latinBytes('[blockstart:500]\n\xa3\xf3d\x9f\n[blockend:500]\n'),
    );
    dir.write(
      'text/ger/briefings/0500.hlt',
      latinBytes('<include:$local$\\briefings.txt,500,1>\nWOLNO\x8c\xc6'),
    );
    const briefing = await resolveMapBriefing(dir.folder, [500]);
    expect(
      briefing?.pages.ger?.['500']?.filter((block) => block.kind === 'text').map((block) => block.text),
    ).toEqual(['Łódź\nWOLNOŚĆ']);
  });

  it('falls back as a whole file when a legacy byte sequence is not valid UTF-8', () => {
    expect(decodeMapText(latinBytes('Bj\xf6rn i \xb3\xf3d\x9f'), 'ger')).toBe('Björn i łódź');
  });

  it('reads a script file as UTF-8 when the whole file is, otherwise as CP1250', () => {
    const label = (bytes: Uint8Array) => scriptFileSections(bytes)[0]?.props[0]?.values[0];
    const script = (debuginfo: string) => `[MissionData]\ndebuginfo "${debuginfo}"\nactive 1\n`;
    expect(label(new TextEncoder().encode(script('Porażka, więc źle')))).toBe('Porażka, więc źle');
    expect(label(latinBytes(script('Pora\xbfka, wi\xeac \x9fle')))).toBe('Porażka, więc źle');
  });
});

describe('liftStrings', () => {
  it('writes one record per string id with each language that carries it', () => {
    const warnings: string[] = [];
    const strings = liftStrings(
      'wyspa',
      { pol: { 0: 'Wyspa', 1: '', 7: 'Opis' }, eng: { 0: 'Island', 1: '' }, ger: { [-1]: 'Fehler' } },
      ['t7', 't12'],
      (message) => warnings.push(message),
    );
    // A text the script names and no table has keeps an empty record, so the reference resolves.
    expect(strings).toEqual({
      header: { document: 'texts', format: MAP_FORMAT_VERSION, map: 'wyspa' },
      texts: { t0: { pol: 'Wyspa', eng: 'Island' }, t1: {}, t7: { pol: 'Opis' }, t12: {} },
    });
    expect(warnings).toEqual(['string id(s) no text id can name skipped: -1']);
  });

  it('cuts a string past the format`s longest text, with a warning', () => {
    const warnings: string[] = [];
    const strings = liftStrings('wyspa', { pol: { 3: 'x'.repeat(MAX_TEXT_CHARS + 1) } }, [], (message) =>
      warnings.push(message),
    );
    expect(strings.texts).toEqual({ t3: { pol: 'x'.repeat(MAX_TEXT_CHARS) } });
    expect(warnings).toEqual([`string(s) cut to ${MAX_TEXT_CHARS} characters: 3`]);
  });
});
