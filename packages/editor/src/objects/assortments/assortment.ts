import type { LandscapeKind } from '../landscape.js';
import { familyOf, SECTION_PARTS, type SectionPart } from '../sections.js';
import { OBJECT_SECTIONS, type ObjectSection } from '../tree.js';
import type { OwnId } from './ours.js';
import type { Sowing } from './sowing.js';

/** What every set holds: the section and the part of it it shows in, what it sows, and how many families
 *  of graphics, species or shoals it draws, which orders the sets of a part, the broad ones first. */
interface AssortmentBase {
  readonly section: ObjectSection;
  readonly part: SectionPart | null;
  readonly sowing: Sowing;
  readonly breadth: number;
}

/**
 * A set of „Postaw”: one named choice that places one of several things, singly a draw at a time or with
 * the brush. Ours carry the editor's own composition and tuning; the pack's come from its map editor
 * lists, tuned by where their graphics grow.
 */
export type Assortment =
  | (AssortmentBase & { readonly source: 'ours'; readonly id: OwnId })
  | (AssortmentBase & {
      readonly source: 'pack';
      /** The name its list gives it, which the catalogue names it by in the author's words. */
      readonly name: string;
    });

/** The key of `assortment`, unique among the sets: ours by id, the pack's by section and list name. */
export const assortmentKey = (assortment: Assortment): string =>
  assortment.source === 'ours' ? `ours:${assortment.id}` : `pack:${assortment.section}:${assortment.name}`;

/** A graphic a set draws and how often. */
export interface Weighed {
  readonly kind: LandscapeKind;
  readonly weight: number;
}

/** The key of `order` whose graphics `keyOf` gives the most draw weight, the earlier on a tie; null where
 *  `keyOf` gives none. */
function heaviest<Key>(
  weighed: readonly Weighed[],
  keyOf: (kind: LandscapeKind) => Key | null,
  order: readonly Key[],
): Key | null {
  const weights = new Map<Key, number>();
  for (const { kind, weight } of weighed) {
    const key = keyOf(kind);
    if (key !== null) weights.set(key, (weights.get(key) ?? 0) + weight);
  }
  let best: Key | null = null;
  for (const key of order)
    if ((weights.get(key) ?? 0) > (best === null ? 0 : (weights.get(best) ?? 0))) best = key;
  return best;
}

/** The section most of what `weighed` places shows in, by its draws: a forest of rare mushrooms among its
 *  trees stands with the trees. Null for nothing. */
export const sectionOfDraws = (weighed: readonly Weighed[]): ObjectSection | null =>
  heaviest(weighed, (kind) => kind.section, OBJECT_SECTIONS);

/** The part of `section` most of what `weighed` places there shows in, by its draws; null in a section
 *  without parts. */
export const partOfDraws = (weighed: readonly Weighed[], section: ObjectSection): SectionPart | null =>
  heaviest(weighed, (kind) => (kind.section === section ? kind.part : null), SECTION_PARTS[section] ?? []);

/** How many families the graphics of `names` are of. */
export const familiesOf = (names: Iterable<string>): number => new Set([...names].map(familyOf)).size;
