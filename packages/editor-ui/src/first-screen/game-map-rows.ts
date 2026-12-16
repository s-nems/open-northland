import { localizedMapText } from '@open-northland/content/map/strings';
import { tutorialStepOf } from '@open-northland/content/map/tutorial';
import { minimapUrl } from '@open-northland/content/map-source/files';
import type { MapSource } from '@open-northland/content/map-source/sources';
import { isMultiplayerMapType, type Language } from '@open-northland/data';
import type { MapKind } from '@open-northland/editor/players';
import { hasWords, searchWords } from '@open-northland/ui/parts/name-search';

/** The groups „Otwórz kopię mapy z gry” lists, in the order of the game's map list tabs: the maps
 *  outside any campaign, the campaigns' missions, the tutorial's lessons. */
const MAP_GROUPS = ['free', 'campaign', 'tutorial'] as const;
export type GameMapGroup = (typeof MAP_GROUPS)[number];

/** A map of the game as „Otwórz kopię mapy z gry” lists it. */
export interface GameMapRow {
  readonly id: string;
  /** Its name in the reader's language; null for a map without one, which shows its id. */
  readonly name: string | null;
  /** As the game's lists take it: a map listed under multiplayer is a skirmish. */
  readonly kind: MapKind;
  readonly group: GameMapGroup;
  /** The seats a person or the computer may play. */
  readonly players: number;
  /** What the game's list says of it in the reader's language; null without a description. */
  readonly description: string | null;
  /** Where its preview shows from: the terrain minimap the game ships, else its own picture; null
   *  without either. */
  readonly previewUrl: string | null;
}

/**
 * The game's maps the editor may open as a copy, read from the listing alone: every map but the
 * author's own, which „Moje mapy” holds, and those the game will not play or must convert again. The
 * groups follow one another as `MAP_GROUPS` orders them; inside them the maps stand as the game's
 * lists stand them: a campaign's missions and the lessons by number, every other map by its name as
 * `compare` orders labels, then by id.
 */
export function gameMapRows(
  sources: readonly MapSource[],
  language: Language,
  compare: (a: string, b: string) => number,
): readonly GameMapRow[] {
  const placed = sources
    .filter((source) => source.editor !== true && source.refused === undefined && !source.stale)
    .map(({ entry, pictureUrl, catalog, local }) => {
      const { campaign } = entry;
      const row: GameMapRow = {
        id: entry.id,
        name: localizedMapText(entry.name, language) ?? null,
        kind: isMultiplayerMapType(entry.mapTypes ?? []) ? 'skirmish' : 'scenario',
        group:
          campaign === undefined ? 'free' : tutorialStepOf(campaign) === undefined ? 'campaign' : 'tutorial',
        players: (entry.players ?? []).filter((slot) => slot.type !== 'none').length,
        description: localizedMapText(entry.description, language) ?? null,
        // Only a shipped map's minimap is served; an installed map shows its own picture.
        previewUrl:
          entry.minimap && catalog === undefined && local === undefined
            ? minimapUrl(entry.id)
            : (pictureUrl ?? null),
      };
      return { row, campaign };
    });
  const named = (row: GameMapRow): string => row.name ?? row.id;
  return placed
    .sort(
      (a, b) =>
        MAP_GROUPS.indexOf(a.row.group) - MAP_GROUPS.indexOf(b.row.group) ||
        (a.campaign?.campaignId ?? 0) - (b.campaign?.campaignId ?? 0) ||
        (a.campaign?.missionId ?? 0) - (b.campaign?.missionId ?? 0) ||
        compare(named(a.row), named(b.row)) ||
        a.row.id.localeCompare(b.row.id),
    )
    .map(({ row }) => row);
}

/** The rows whose name or id holds every word of `query`, folding case and diacritics. */
export function foundRows(rows: readonly GameMapRow[], query: string): readonly GameMapRow[] {
  const sought = searchWords(query);
  return sought.length === 0 ? rows : rows.filter((row) => hasWords(`${row.name ?? ''}\n${row.id}`, sought));
}
