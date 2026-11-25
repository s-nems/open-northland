import { MAP_TEXT_LANGUAGES, type MapText } from '@open-northland/data';
import { MAP_FORMAT_VERSION, type StringsDocument, TextId } from '@open-northland/data/map-format';
import type { MapStringTables } from './meta.js';

/** The supported map corpus uses CP1250 in Latin slots, including Polish text stored under `ger`.
 * German umlauts and ß share those byte positions. The Russian slot uses CP1251. Italian text uses
 * CP1252, where CP1250 would read `à è ì ò ù` as `ŕ č ě ň ů`. */
export function mapTextEncoding(language: string): string {
  return language === 'rus' ? 'windows-1251' : language === 'ita' ? 'windows-1252' : 'windows-1250';
}

/** Authored plaintext may be UTF-8; accept it only when the entire file decodes without errors. */
export function decodeMapText(bytes: Uint8Array, language: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(mapTextEncoding(language)).decode(bytes);
  }
}

/**
 * A folder's string tables as the map's strings document: one record per string id, with the text
 * of every language whose table carries it. An empty translation is not stored, so a string every
 * table leaves empty keeps a record with no language, and so does each text of `named`, the ids the
 * script names, that no table has. A string id no text id can name (negative, or longer than an
 * id's digits) is left out with a warning.
 */
export function liftStrings(
  mapId: string,
  tables: MapStringTables,
  named: Iterable<TextId>,
  warn: (message: string) => void,
): StringsDocument {
  const texts: Record<TextId, MapText> = {};
  const unnamed = new Set<string>();
  for (const lang of MAP_TEXT_LANGUAGES) {
    for (const [stringId, text] of Object.entries(tables[lang] ?? {})) {
      const id = TextId.safeParse(`t${stringId}`);
      if (!id.success) {
        unnamed.add(stringId);
        continue;
      }
      const record = texts[id.data] ?? {};
      texts[id.data] = record;
      if (text !== '') record[lang] = text;
    }
  }
  for (const id of named) texts[id] ??= {};
  if (unnamed.size > 0) warn(`string id(s) no text id can name skipped: ${[...unnamed].join(', ')}`);
  return { header: { document: 'strings', format: MAP_FORMAT_VERSION, map: mapId }, texts };
}
