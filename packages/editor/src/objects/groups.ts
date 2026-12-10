import type { MapNode } from '@open-northland/data';
import type { LandscapeKind } from './landscape.js';
import {
  GROUND_NAMES,
  type GroundName,
  kindGrounds,
  kindSowing,
  type LandscapePart,
  type LandscapeSowing,
} from './presets.js';
import { hashed, weighted } from './scatter.js';
import { SECTION_PARTS, type SectionPart } from './sections.js';
import { OBJECT_SECTIONS, type ObjectSection } from './tree.js';

/** A group of the map editor's list as the content holds it: its name and the graphics it places, each
 *  at a level and with how often it is drawn. */
export interface LandscapeGroupRow {
  readonly name: string;
  readonly items: readonly { readonly graphic: string; readonly level: number; readonly weight: number }[];
}

/** One thing a group places: a graphic at a level, and how often it is drawn against the group's others. */
export interface GroupItem {
  readonly kind: LandscapeKind;
  readonly level: number;
  readonly weight: number;
}

/** A group as „Postaw” offers it: its name in its editor's list, the section and the part of it it
 *  shows in and what it places. */
export interface LandscapeGroup {
  readonly name: string;
  readonly section: ObjectSection;
  readonly part: SectionPart | null;
  readonly items: readonly GroupItem[];
}

/** The items of `row` the content can place: a kind it has, at a level the kind takes. A chest's level
 *  in the list is its contents type; the list's chest groups hold one chest each, which the catalogue
 *  offers with its contents. */
function placeable(row: LandscapeGroupRow, kinds: ReadonlyMap<string, LandscapeKind>): GroupItem[] {
  return row.items.flatMap(({ graphic, level, weight }) => {
    const kind = kinds.get(graphic);
    return kind === undefined || level < 1 || level > kind.highest ? [] : [{ kind, level, weight }];
  });
}

/** The key of `order` whose items `keyOf` gives the most draw weight, the earlier on a tie; null where
 *  `keyOf` gives none. */
function heaviest<Key>(
  items: readonly GroupItem[],
  keyOf: (item: GroupItem) => Key | null,
  order: readonly Key[],
): Key | null {
  const weights = new Map<Key, number>();
  for (const item of items) {
    const key = keyOf(item);
    if (key !== null) weights.set(key, (weights.get(key) ?? 0) + item.weight);
  }
  let best: Key | null = null;
  for (const key of order)
    if ((weights.get(key) ?? 0) > (best === null ? 0 : (weights.get(best) ?? 0))) best = key;
  return best;
}

/** The section most of what `items` place shows in, by their draws: a forest of rare mushrooms among
 *  its trees stands with the trees. */
const sectionOfItems = (items: readonly GroupItem[]): ObjectSection | null =>
  heaviest(items, ({ kind }) => kind.section, OBJECT_SECTIONS);

/** The part of `section` most of what `items` place there shows in, by their draws; null in a section
 *  without parts. */
const partOfItems = (items: readonly GroupItem[], section: ObjectSection): SectionPart | null =>
  heaviest(items, ({ kind }) => (kind.section === section ? kind.part : null), SECTION_PARTS[section] ?? []);

/** The things `items` place and how often, as one key whatever their order. */
const drawKey = (items: readonly GroupItem[]): string =>
  items
    .map(({ kind, level, weight }) => `${kind.name}\u0000${level}\u0000${weight}`)
    .sort()
    .join('\u0001');

/**
 * The groups of `rows` „Postaw” offers, in the lists' order: each that places more than one item, since
 * one of a single item is that graphic, which the catalogue offers on its own. A group stands in the
 * section and the part most of its draws fall in. A list repeats some names in one section (two groups of
 * palms, of beeches, of khaki and grey debris); rows of more than one item are offered as one, their items
 * together, an item listed twice drawn by its weights summed. A row that draws the very items of an
 * earlier one, as the community list repeats most of the original's under names of its own, is left out.
 * An item of a kind the content lacks, or at a level the kind does not take, is left out.
 */
export function landscapeGroups(
  rows: readonly LandscapeGroupRow[],
  kinds: ReadonlyMap<string, LandscapeKind>,
): readonly LandscapeGroup[] {
  const merged = new Map<string, { name: string; section: ObjectSection; items: Map<string, GroupItem> }>();
  const drawn = new Set<string>();
  for (const row of rows) {
    const items = placeable(row, kinds);
    const section = sectionOfItems(items);
    const key = drawKey(items);
    if (items.length < 2 || section === null || drawn.has(key)) continue;
    drawn.add(key);
    const named = `${section}\u0000${row.name}`;
    const group = merged.get(named) ?? { name: row.name, section, items: new Map<string, GroupItem>() };
    merged.set(named, group);
    for (const item of items) {
      const at = `${item.kind.name}\u0000${item.level}`;
      const held = group.items.get(at);
      group.items.set(at, held === undefined ? item : { ...held, weight: held.weight + item.weight });
    }
  }
  return [...merged.values()].flatMap(({ name, section, items }) => {
    const placed = [...items.values()];
    return placed.length < 2 ? [] : [{ name, section, part: partOfItems(placed, section), items: placed }];
  });
}

/**
 * What a stroke of `group` sows: a part for each set of its items `partOf` puts together by graphic name
 * (a family of graphics), drawn by its items' weights summed; within a part, an item by its weight at its
 * own level. Each item grows where a preset grows its kind, else on every ground; the stroke is as dense,
 * clumped and steep as its first item's kind alone.
 */
export function groupSowing(group: LandscapeGroup, partOf: (name: string) => string): LandscapeSowing {
  const parts = new Map<string, GroupItem[]>();
  for (const item of group.items) {
    const key = partOf(item.kind.name);
    parts.set(key, [...(parts.get(key) ?? []), item]);
  }
  const first = group.items[0];
  const { share, clumping, steepest } = (first === undefined ? null : kindSowing(first.kind).sowing) ?? {
    share: 0,
    clumping: 0,
    steepest: null,
  };
  return {
    sows: 'landscape',
    section: group.section,
    parts: [...parts.values()].map((items): LandscapePart => {
      const kinds: Partial<Record<GroundName, string[]>> = {};
      for (const { kind } of items)
        for (const ground of kindGrounds(kind) ?? GROUND_NAMES) {
          const names = kinds[ground] ?? [];
          kinds[ground] = names.includes(kind.name) ? names : [...names, kind.name];
        }
      return {
        weight: items.reduce((sum, item) => sum + item.weight, 0),
        kinds,
        draws: items.map(({ kind, level, weight }) => ({ name: kind.name, level, weight })),
      };
    }),
    share,
    clumping,
    steepest,
  };
}

/** Whether some item of `group` has grounds a preset gives its kind, which „Tylko tam, gdzie to rośnie”
 *  holds it to. */
export const groupHabitat = (group: LandscapeGroup): boolean =>
  group.items.some(({ kind }) => kindGrounds(kind) !== null);

/** The item a click of `group` places on node `at` under draw `seed`, by the items' weights: the same for
 *  the same node and seed, another for another node. */
export function groupItemAt(group: LandscapeGroup, seed: number, at: MapNode): GroupItem | undefined {
  const draw = hashed(at.hx, at.hy, seed);
  return weighted(group.items, () => draw);
}
