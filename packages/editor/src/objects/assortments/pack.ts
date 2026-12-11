import type { LandscapeKind } from '../landscape.js';
import { familyOf, familyWithout, type SectionPart, SNOW_WORD } from '../sections.js';
import type { ObjectSection } from '../tree.js';
import { type Assortment, familiesOf, partOfDraws, sectionOfDraws } from './assortment.js';
import { habitatOf, LONE, type Tuning } from './habitat.js';
import {
  GROUND_NAMES,
  type GroundName,
  type LandscapePart,
  type LandscapeSowing,
  type LevelDraw,
  type PartDraw,
} from './sowing.js';

/** A group of the map editor's lists as the content holds it: its name and the graphics it places, each
 *  at a level and with how often it is drawn. */
export interface LandscapeGroupRow {
  readonly name: string;
  readonly items: readonly { readonly graphic: string; readonly level: number; readonly weight: number }[];
}

/** One thing a row places: a graphic at a level, and how often it is drawn against the row's others. */
interface Item {
  readonly kind: LandscapeKind;
  readonly level: number;
  readonly weight: number;
}

/** Rows of the lists no rule below leaves out that the catalogue leaves out all the same. Editor design
 *  values. */
const LEFT_OUT: ReadonlySet<string> = new Set([
  // „Dead trees” of the original's list draws these two dead trees and the third one too.
  'tree_dead 01',
]);

/** The items of `row` the content can place: a kind it has, at a level the kind takes. A chest's level in
 *  the list is its contents type; the lists' chest groups hold one chest each, which the catalogue offers
 *  with its contents. */
function placeable(row: LandscapeGroupRow, kinds: ReadonlyMap<string, LandscapeKind>): Item[] {
  return row.items.flatMap(({ graphic, level, weight }) => {
    const kind = kinds.get(graphic);
    return kind === undefined || level < 1 || level > kind.highest ? [] : [{ kind, level, weight }];
  });
}

/** The graphics `items` place, as one key whatever their levels, weights and order. */
const graphicsKey = (items: Iterable<Item>): string =>
  [...new Set([...items].map(({ kind }) => kind.name))].sort().join('\u0000');

/** The content's graphics of each family, by name. */
function graphicsByFamily(kinds: ReadonlyMap<string, LandscapeKind>): ReadonlyMap<string, readonly string[]> {
  const families = new Map<string, string[]>();
  for (const name of [...kinds.keys()].sort()) {
    const family = familyOf(name);
    families.set(family, [...(families.get(family) ?? []), name]);
  }
  return families;
}

/** Each family's snowy kind among `families`: the family of the same words with „snow” among them. */
function snowyFamilies(families: Iterable<string>): ReadonlyMap<string, string> {
  const snowy = new Map<string, string>();
  for (const family of families) {
    const base = familyWithout(family, SNOW_WORD);
    if (base !== null) snowy.set(base, family);
  }
  return snowy;
}

/**
 * The draws of one family's `items`: a graphic that grows in stages once, full grown, at the weight of all
 * its items, with the ages they name where they name more than one, which „Różny wiek” draws by; any
 * other graphic at each level an item names.
 */
function familyDraws(items: readonly Item[]): PartDraw[] {
  const byGraphic = new Map<string, Item[]>();
  for (const item of items) byGraphic.set(item.kind.name, [...(byGraphic.get(item.kind.name) ?? []), item]);
  return [...byGraphic.values()].flatMap((own): PartDraw[] => {
    const [first] = own;
    if (first === undefined) return [];
    const { kind } = first;
    if (!kind.grows || kind.highest <= 1)
      return own.map(({ level, weight }) => ({ name: kind.name, level, weight }));
    const weight = own.reduce((sum, item) => sum + item.weight, 0);
    const ages = own.map(({ level, weight: drawn }) => ({ level, weight: drawn }));
    return [{ name: kind.name, level: kind.highest, weight, ...(ages.length > 1 ? { ages } : {}) }];
  });
}

/** What a part of a pack set holds while it is built: its families in the order they came. */
interface PartFamilies {
  readonly place: SectionPart | ObjectSection;
  readonly families: string[];
}

/**
 * The parts of a set placing `items` from its place `own`, and the tuning it sows by. A family of its own
 * place is a part of its own; the others gather by their place, a part for each place, as „Skład” names
 * them. A part grows where its families' habitat says, everywhere for a family without one, and on snow
 * also as its family's snowy kind where the family does not grow there. Most of a set's draws fall on the
 * families of one tuning, or on families without one; the set stands as that tuning has it, so its
 * leading families stand as densely as the pack's maps hold them whatever else it adds between, and a set
 * led by families without one lies loose.
 */
function packSowing(
  section: ObjectSection,
  own: SectionPart | ObjectSection,
  items: readonly Item[],
  graphics: ReadonlyMap<string, readonly string[]>,
  snowy: ReadonlyMap<string, string>,
): LandscapeSowing {
  const byFamily = new Map<string, Item[]>();
  for (const item of items) {
    const family = familyOf(item.kind.name);
    byFamily.set(family, [...(byFamily.get(family) ?? []), item]);
  }
  const groups = new Map<string, PartFamilies>();
  for (const [family, held] of byFamily) {
    const kind = held[0]?.kind;
    const place = kind === undefined ? own : (kind.part ?? kind.section);
    const key = place === own ? `family:${family}` : `place:${place}`;
    const group = groups.get(key) ?? { place, families: [] };
    group.families.push(family);
    groups.set(key, group);
  }
  const parts = [...groups.values()].map(({ place, families }): LandscapePart => {
    const kinds: Partial<Record<GroundName, string[]>> = {};
    const add = (ground: GroundName, names: readonly string[]): void => {
      const held = kinds[ground] ?? [];
      kinds[ground] = [...held, ...names.filter((name) => !held.includes(name))];
    };
    const held = families.flatMap((family) => byFamily.get(family) ?? []);
    for (const family of families) {
      const names = [...new Set((byFamily.get(family) ?? []).map(({ kind }) => kind.name))];
      const habitat = habitatOf(family);
      for (const ground of habitat?.grounds ?? GROUND_NAMES) add(ground, names);
      const snowFamily = snowy.get(family);
      const growsOnSnow =
        snowFamily !== undefined && habitatOf(snowFamily)?.grounds.includes('snow') === true;
      if (habitat !== null && !habitat.grounds.includes('snow') && growsOnSnow)
        add('snow', graphics.get(snowFamily) ?? []);
    }
    return {
      weight: held.reduce((sum, item) => sum + item.weight, 0),
      kinds,
      draws: families.flatMap((family) => familyDraws(byFamily.get(family) ?? [])),
      ...(families.length > 1 ? { place } : {}),
    };
  });
  const weights = new Map<Tuning | null, number>();
  let total = 0;
  for (const item of items) {
    const tuning = habitatOf(familyOf(item.kind.name))?.tuning ?? null;
    weights.set(tuning, (weights.get(tuning) ?? 0) + item.weight);
    total += item.weight;
  }
  let leading: Tuning | null = null;
  let most = 0;
  for (const [tuning, weight] of weights)
    if (weight > most) {
      leading = tuning;
      most = weight;
    }
  const tuning = leading ?? LONE;
  const share = leading === null ? LONE.share : Math.min(1, (tuning.share * total) / most);
  return { sows: 'landscape', section, parts, share, clumping: tuning.clumping, steepest: tuning.steepest };
}

/** A list's rows of one name in one section, as one: what they place, an item listed twice by its weights
 *  summed. */
interface Listed {
  readonly name: string;
  readonly section: ObjectSection;
  readonly items: Map<string, Item>;
}

/**
 * The rows of `rows` that place more than one item, by name and section, in the lists' order: a row of one
 * graphic at one level is that graphic, which the catalogue offers on its own. A list repeats some names
 * in one section (two rows of palms, of beeches, of khaki and grey debris), which are one. A row of more
 * than one graphic that places the very graphics of an earlier row of another name, as the community list
 * repeats some of the original's under names of its own, is left out, whatever its levels and weights:
 * the original's list comes first.
 * An item of a kind the content lacks, or at a level the kind does not take, is left out.
 */
function listedRows(rows: readonly LandscapeGroupRow[], kinds: ReadonlyMap<string, LandscapeKind>): Listed[] {
  const merged = new Map<string, Listed>();
  /** The name and section of the first row of each set of several graphics. */
  const seen = new Map<string, string>();
  for (const row of rows) {
    const items = placeable(row, kinds);
    const section = sectionOfDraws(items);
    if (LEFT_OUT.has(row.name) || items.length < 2 || section === null) continue;
    const named = `${section}\u0000${row.name}`;
    const key = graphicsKey(items);
    if (new Set(items.map(({ kind }) => kind.name)).size > 1) {
      const first = seen.get(key) ?? named;
      if (first !== named) continue;
      seen.set(key, named);
    }
    const listed = merged.get(named) ?? { name: row.name, section, items: new Map<string, Item>() };
    merged.set(named, listed);
    for (const item of items) {
      const at = `${item.kind.name}\u0000${item.level}`;
      const held = listed.items.get(at);
      listed.items.set(at, held === undefined ? item : { ...held, weight: held.weight + item.weight });
    }
  }
  return [...merged.values()];
}

/** Whether `listed` places more than one graphic: a set, not one graphic's levels. */
const placesSeveral = (listed: Listed): boolean =>
  new Set([...listed.items.values()].map(({ kind }) => kind.name)).size > 1;

/** The graphics a landscape sowing may place, as one key whatever their order. */
const sowingKey = (sowing: LandscapeSowing): string =>
  [...new Set(sowing.parts.flatMap((part) => Object.values(part.kinds).flat()))].sort().join('\u0000');

/**
 * The sets of the pack's map editor lists ({@link listedRows}), in the lists' order: each of more than one
 * graphic, since one of a graphic at several levels is that graphic's level choice ({@link listedLevels})
 * and one of a graphic at one level that graphic. A set stands in the section and the part most of its
 * draws fall in; one that places the very graphics of an earlier set or of one of `ours` is left out.
 */
export function packAssortments(
  rows: readonly LandscapeGroupRow[],
  kinds: ReadonlyMap<string, LandscapeKind>,
  ours: readonly Assortment[] = [],
): readonly Assortment[] {
  const graphics = graphicsByFamily(kinds);
  const snowy = snowyFamilies(graphics.keys());
  const kept = new Set(
    ours.flatMap(({ sowing }) => (sowing.sows === 'landscape' ? [sowingKey(sowing)] : [])),
  );
  return listedRows(rows, kinds).flatMap((listed): Assortment[] => {
    const { name, section } = listed;
    const placed = [...listed.items.values()];
    const key = graphicsKey(placed);
    if (!placesSeveral(listed) || kept.has(key)) return [];
    kept.add(key);
    const part = partOfDraws(placed, section);
    const sowing = packSowing(section, part ?? section, placed, graphics, snowy);
    const breadth = familiesOf(placed.map(({ kind }) => kind.name));
    return [{ source: 'pack', name, section, part, sowing, breadth }];
  });
}

/**
 * The levels the lists draw a graphic at, where rows of one name place that graphic alone at more than one
 * level, as the original's list does every pile of goods and a few plants: by graphic, every level those
 * rows name, lowest first, with their weights summed. „Losowo” of the graphic's level draws by them.
 */
export function listedLevels(
  rows: readonly LandscapeGroupRow[],
  kinds: ReadonlyMap<string, LandscapeKind>,
): ReadonlyMap<string, readonly LevelDraw[]> {
  const levels = new Map<string, Map<number, number>>();
  for (const listed of listedRows(rows, kinds)) {
    const items = [...listed.items.values()];
    const [first] = items;
    if (first === undefined || placesSeveral(listed) || items.length < 2) continue;
    const held = levels.get(first.kind.name) ?? new Map<number, number>();
    for (const { level, weight } of items) held.set(level, (held.get(level) ?? 0) + weight);
    levels.set(first.kind.name, held);
  }
  return new Map(
    [...levels].map(([name, held]) => [
      name,
      [...held].sort(([a], [b]) => a - b).map(([level, weight]) => ({ level, weight })),
    ]),
  );
}
