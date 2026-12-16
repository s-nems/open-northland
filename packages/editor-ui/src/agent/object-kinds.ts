import type { ContentSet } from '@open-northland/data';
import {
  landscapeKinds,
  type ObjectSection,
  rarelyPlacedIn,
  type SectionPart,
} from '@open-northland/editor/objects';
import type { ContentPort, ObjectKind } from '@open-northland/editor-agent/ports';

/** The agent's kind of each part of the Objects stage's plants and rocks: a rock that gives no stone, a
 *  quarried rock's remains or one in water, is no rock the agent quarries. */
const PART_KINDS: Readonly<Record<SectionPart, ObjectKind>> = {
  trees: 'tree',
  bushes: 'bush',
  mushrooms: 'mushroom',
  crops: 'crop',
  meadow: 'meadow',
  stone: 'rock',
  stoneless: 'other',
};

/** The agent's kind of each other section a landscape object of the Objects stage stands in; the rest
 *  are decorations, or other things where an author rarely places them. */
const SECTION_KINDS: Readonly<Partial<Record<ObjectSection, ObjectKind>>> = {
  deposits: 'deposit',
  goods: 'good',
  chests: 'chest',
  walls: 'wall',
  effects: 'effect',
};

/** What each landscape object of `content` is, by its name, as the Objects stage files it. */
export function objectKinds(content: ContentSet): NonNullable<ContentPort['objectKind']> {
  const kinds = new Map<string, ObjectKind>();
  for (const { name, section, part } of landscapeKinds(content).values())
    kinds.set(
      name,
      part !== null
        ? PART_KINDS[part]
        : (SECTION_KINDS[section] ?? (rarelyPlacedIn(section) ? 'other' : 'decor')),
    );
  return (name) => kinds.get(name);
}
