import { isMultiplayerMapType, type Language } from '@open-northland/data';
import type { MapKind } from '@open-northland/editor/players';
import type { MapSource } from '../../../content/map-source/sources.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { hasWords, searchWords } from '../../../hud/dom/parts/name-search.js';

/** Shipped maps to start from, editor design values: two small skirmishes of two and three players
 *  with three rules each, and a scenario of 22 rules and 15 briefing pages without sub-maps. A data
 *  pack without one of them offers the others. */
export const STARTER_MAPS = ['samotna_gora', 'wody_nilu', 'blekiny_nurt'] as const;

/** A map of the game as „Otwórz kopię mapy z gry” lists it. */
export interface GameMapRow {
  readonly id: string;
  /** Its name in the reader's language; null for a map without one, which shows its id. */
  readonly name: string | null;
  /** As the game's lists take it: a map listed under multiplayer is a skirmish. */
  readonly kind: MapKind;
  readonly campaign: boolean;
  /** The seats a person or the computer may play. */
  readonly players: number;
  readonly starter: boolean;
}

/**
 * The game's maps the editor may open as a copy, read from the listing alone: every map but the
 * author's own, which „Moje mapy” holds, and those the game will not play or must convert again. The
 * starter maps come first in their order, then the rest by name.
 */
export function gameMapRows(
  sources: readonly MapSource[],
  language: Language,
  collator: Intl.Collator,
): readonly GameMapRow[] {
  const starters: readonly string[] = STARTER_MAPS;
  const rows = sources
    .filter((source) => source.editor !== true && source.refused === undefined && !source.stale)
    .map(({ entry }): GameMapRow => {
      return {
        id: entry.id,
        name: localizedMapText(entry.name, language) ?? null,
        kind: isMultiplayerMapType(entry.mapTypes ?? []) ? 'skirmish' : 'scenario',
        campaign: entry.campaign !== undefined,
        players: (entry.players ?? []).filter((slot) => slot.type !== 'none').length,
        starter: starters.includes(entry.id),
      };
    });
  const named = (row: GameMapRow): string => row.name ?? row.id;
  return rows.sort((a, b) => {
    const rank = (row: GameMapRow): number => (row.starter ? starters.indexOf(row.id) : starters.length);
    return rank(a) - rank(b) || collator.compare(named(a), named(b));
  });
}

/** The rows whose name or id holds every word of `query`, folding case and diacritics. */
export function foundRows(rows: readonly GameMapRow[], query: string): readonly GameMapRow[] {
  const sought = searchWords(query);
  return sought.length === 0 ? rows : rows.filter((row) => hasWords(`${row.name ?? ''}\n${row.id}`, sought));
}
