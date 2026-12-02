import { MAP_TEXT_LANGUAGES, type MapText } from '@open-northland/data';
import {
  clipText,
  MAP_FORMAT_VERSION,
  MAX_TEXT_CHARS,
  type TextId,
  type TextsDocument,
} from '@open-northland/data/map-format';
import { parseIniSections, type RuleSection } from '@open-northland/formats/ini';
import type { MapStringTables } from './meta.js';
import { textIdOf } from './script/values.js';

/** The code page of a map folder's script files (`map.ini` and the `.inc` files) not written in UTF-8. */
const SCRIPT_FILE_ENCODING = 'windows-1250';

/** The supported map corpus uses CP1250 in Latin slots, including Polish text stored under `ger`.
 * German umlauts and ß share those byte positions. The Russian slot uses CP1251. Italian text uses
 * CP1252, where CP1250 would read `à è ì ò ù` as `ŕ č ě ň ů`. */
export function mapTextEncoding(language: string): string {
  return language === 'rus' ? 'windows-1251' : language === 'ita' ? 'windows-1252' : 'windows-1250';
}

/**
 * A map file's text, decided per file: UTF-8 when the whole file decodes as UTF-8, otherwise
 * `encoding`. A legacy file reads as UTF-8 only when every byte above ASCII falls into a valid
 * sequence: a pair such as `ÓŁ` can, a lone `ł` or `ś` cannot.
 */
function decodeMapFile(bytes: Uint8Array, encoding: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(encoding).decode(bytes);
  }
}

/** A string table, `briefings.txt` or page of `language`'s text folder. */
export function decodeMapText(bytes: Uint8Array, language: string): string {
  return decodeMapFile(bytes, mapTextEncoding(language));
}

/** A script file of a map folder (`map.ini`, `player.inc`, `mission.inc`, ...) as its sections. */
export function scriptFileSections(bytes: Uint8Array): RuleSection[] {
  return parseIniSections(decodeMapFile(bytes, SCRIPT_FILE_ENCODING));
}

/**
 * A folder's string tables as the map's texts document: one record per string id, with the text
 * of every language whose table carries it. An empty translation is not stored, so a string every
 * table leaves empty keeps a record with no language, and so does each text of `named`, the ids the
 * script names, that no table has. A string id no text id can name (negative, or longer than an
 * id's digits) is left out, and a text past the format's length cut to it, each with a warning.
 */
export function liftStrings(
  mapId: string,
  tables: MapStringTables,
  named: Iterable<TextId>,
  warn: (message: string) => void,
): TextsDocument {
  const texts: Record<TextId, MapText> = {};
  const unnamed = new Set<string>();
  const cut = new Set<string>();
  for (const lang of MAP_TEXT_LANGUAGES) {
    for (const [stringId, text] of Object.entries(tables[lang] ?? {})) {
      const id = textIdOf(stringId);
      if (id === undefined) {
        unnamed.add(stringId);
        continue;
      }
      const record = texts[id] ?? {};
      texts[id] = record;
      const fitted = clipText(text, MAX_TEXT_CHARS);
      if (fitted !== text) cut.add(stringId);
      if (fitted !== '') record[lang] = fitted;
    }
  }
  for (const id of named) texts[id] ??= {};
  if (unnamed.size > 0) warn(`string id(s) no text id can name skipped: ${[...unnamed].join(', ')}`);
  if (cut.size > 0) warn(`string(s) cut to ${MAX_TEXT_CHARS} characters: ${[...cut].join(', ')}`);
  return { header: { document: 'texts', format: MAP_FORMAT_VERSION, map: mapId }, texts };
}
