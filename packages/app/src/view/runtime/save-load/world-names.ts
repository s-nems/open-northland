import type { MapsIndexEntry, MapText, MapTextLanguage } from '@open-northland/data';
import { subMapStem } from '@open-northland/data/map-format';
import type { SaveGameHeader } from '@open-northland/sim';
import { loadMapSources } from '../../../content/map-source/index.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { currentLocale, sceneCopy } from '../../../i18n/index.js';

/** World tokens of scene entries; everything else is a decoded map id or a sub-map of one
 *  (`entries/scene/index.ts`). */
export const SCENE_TOKEN_PREFIX = 'scene:';

/** The world a save header names: the map id or scene token, and the sub-map of that map. */
export type SavedWorld = Pick<SaveGameHeader, 'mapId' | 'subMapId'>;

/** The one token a world's saves are listed, matched and autosaved under: its map id or scene token,
 *  and for a sub-map the name its documents are served under, its map's id first. */
export function worldTokenOf({ mapId, subMapId }: SavedWorld): string | null {
  return mapId === null || subMapId === null ? mapId : subMapStem(mapId, subMapId);
}

/** The map a map world's token names: a sub-map's token names its map first, and a map id holds no
 *  dot. */
function mapOfToken(token: string): string {
  const dot = token.indexOf('.');
  return dot < 0 ? token : token.slice(0, dot);
}

/** A world's display name from its token and, for a sub-map, the title its saves recorded. */
export type WorldNameOf = (token: string | null, title?: MapText | null) => string | null;

/**
 * The token-to-display-name join: a scene's localized title, a map's index display name in `lang`, a
 * sub-map world by its title or else its map's, or the raw token when neither source knows it.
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
  return (token, title) => {
    if (token === null) return null;
    const own = title === undefined || title === null ? undefined : localizedMapText(title, lang);
    if (own !== undefined) return own;
    if (token.startsWith(SCENE_TOKEN_PREFIX)) {
      const id = token.slice(SCENE_TOKEN_PREFIX.length);
      return sceneCopy(id)?.title ?? id;
    }
    return byId.get(mapOfToken(token)) ?? token;
  };
}

/** The join over the shipped and installed maps, read through the map source layer on every call so a
 *  map installed since shows its name; contentless checkouts degrade to token pass-through. */
export async function worldNameIndex(): Promise<WorldNameOf> {
  return worldNamesOf((await loadMapSources()).map((source) => source.entry));
}
