import type { MapsIndexEntry, MapTextLanguage } from '@open-northland/data';
import type { SaveGameHeader } from '@open-northland/sim';
import { loadMapSources } from '../../../content/map-source/index.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { currentLocale, sceneCopy } from '../../../i18n/index.js';

/** World tokens of scene entries; everything else is a decoded map id (`entries/scene/index.ts`). */
export const SCENE_TOKEN_PREFIX = 'scene:';
/** What a sub-map world's token holds between its map id, which holds no dot, and its sub-map id. */
const SUB_MAP_TOKEN_INFIX = '.sub-';

/** The world a save header names: the map id or scene token, and the sub-map of that map. */
export type SavedWorld = Pick<SaveGameHeader, 'mapId' | 'subMapId'>;

/** The one token a world's saves are listed, matched and autosaved under: its map id or scene token,
 *  and for a sub-map its map's id followed by the sub-map's. */
export function worldTokenOf({ mapId, subMapId }: SavedWorld): string | null {
  return mapId === null || subMapId === null ? mapId : `${mapId}${SUB_MAP_TOKEN_INFIX}${subMapId}`;
}

export type WorldNameOf = (token: string | null) => string | null;

/**
 * The token-to-display-name join: a scene's localized title, a map's index display name in `lang`, a
 * sub-map world by its map's, or the raw token when neither source knows it.
 */
export function worldNamesOf(
  entries: readonly MapsIndexEntry[],
  lang: MapTextLanguage = currentLocale(),
): WorldNameOf {
  const byId = new Map(
    entries.flatMap((entry) => {
      const name = localizedMapText(entry.name, lang);
      return name !== undefined ? [[entry.id, name] as const] : [];
    }),
  );
  return (token) => {
    if (token === null) return null;
    if (token.startsWith(SCENE_TOKEN_PREFIX)) {
      const id = token.slice(SCENE_TOKEN_PREFIX.length);
      return sceneCopy(id)?.title ?? id;
    }
    const infix = token.indexOf(SUB_MAP_TOKEN_INFIX);
    return byId.get(infix < 0 ? token : token.slice(0, infix)) ?? token;
  };
}

/** The join over the shipped and installed maps, read through the map source layer on every call so a
 *  map installed since shows its name; contentless checkouts degrade to token pass-through. */
export async function worldNameIndex(): Promise<WorldNameOf> {
  return worldNamesOf((await loadMapSources()).map((source) => source.entry));
}
