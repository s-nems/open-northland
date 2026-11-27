import type { MapTextLanguage } from '@open-northland/data';
import type { MetaDocument } from '@open-northland/data/map-format';
import { localizedMapText } from '../../../game/map/strings.js';
import { formatMessage } from '../../../i18n/index.js';

/**
 * The name of sub-map `id` in `language` or the language a reader of it falls back to: its title, two
 * of one title told apart by their place in the map's list through `apart` („KOLOS (mapa podrzędna
 * 1)”); undefined for a sub-map the map does not list.
 */
export function subMapName(
  meta: Pick<MetaDocument, 'subMaps'>,
  id: string,
  language: MapTextLanguage,
  apart: string,
): string | undefined {
  const all = meta.subMaps;
  const at = all.findIndex((subMap) => subMap.id === id);
  const found = all[at];
  const title = found === undefined ? undefined : localizedMapText(found.title, language);
  if (title === undefined) return undefined;
  const shared = all.some((other) => other.id !== id && localizedMapText(other.title, language) === title);
  return shared ? formatMessage(apart, { title, number: at + 1 }) : title;
}
