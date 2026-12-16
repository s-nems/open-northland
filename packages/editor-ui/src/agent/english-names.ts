import type { GuiStrings } from '@open-northland/content/gui/gfx';
import type { ContentSet } from '@open-northland/data';
import type { ContentPort, DisplayedContent } from '@open-northland/editor-agent/ports';

/** The game's string table each kind of content name is named in, by the row's type id. A vehicle is
 *  also a good of the same slug, which the goods table names. */
const TABLES: Readonly<Record<DisplayedContent, string>> = {
  tribe: 'tribes',
  job: 'jobs',
  vehicleType: 'goods',
  good: 'goods',
  houseType: 'houses',
};

interface Typed {
  readonly id: string;
  readonly typeId: number;
}

/**
 * The English name the game shows for a content name, from `strings`, the game's English string tables,
 * and the rows of `content` that give each name its type id; undefined for a name the content or the
 * tables lack. It reads the tables whatever language the player reads; given another language's
 * tables, it names in that language.
 */
export function englishNames(
  content: ContentSet,
  strings: GuiStrings,
): (kind: DisplayedContent, slug: string) => string | undefined {
  const byId = (rows: readonly Typed[]) => new Map(rows.map((row) => [row.id, row.typeId]));
  const goods = byId(content.goods);
  const types: Readonly<Record<DisplayedContent, ReadonlyMap<string, number>>> = {
    tribe: byId(content.tribes),
    job: byId(content.jobs),
    vehicleType: goods,
    good: goods,
    houseType: byId(content.buildings),
  };
  return (kind, slug) => {
    const typeId = types[kind].get(slug);
    return typeId === undefined ? undefined : strings[TABLES[kind]]?.[String(typeId)];
  };
}

/** The names the game shows for a content name in each of `tables`, the string tables of its languages
 *  besides English, each name once; the agent's search finds content by them. */
export function otherNames(
  content: ContentSet,
  tables: readonly GuiStrings[],
): NonNullable<ContentPort['otherNames']> {
  const lookups = tables.map((strings) => englishNames(content, strings));
  return (kind, slug) => [...new Set(lookups.flatMap((lookup) => lookup(kind, slug) ?? []))];
}
