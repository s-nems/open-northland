import {
  groupSowing,
  type LandscapeGroup,
  type LandscapeSowing,
  type ObjectCategory,
} from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { textWords } from '../../../controls/search-words.js';
import type { LandscapeEntry, SearchWords } from './entries.js';
import { familyOf, familyWordOf } from './names.js';

/** A group of the original editor's list as „Postaw” offers it while the catalogue shows groups: one
 *  choice whose every placement draws one of its items. */
export interface GroupEntry {
  readonly thing: 'group';
  readonly group: LandscapeGroup;
  readonly label: string;
  /** What its items are, for its tooltip. */
  readonly tip: string;
  /** The names of the graphics it places, whose own entries it stands for while groups show. */
  readonly covers: ReadonlySet<string>;
  /** The entry of the item drawn most often, the first of those: its tile's picture and the part of the
   *  category it stands in. */
  readonly face: LandscapeEntry;
  /** What its brush sows: a part for each family of its graphics. */
  readonly sowing: LandscapeSowing;
  /** The labels of the sowing's parts, which „Skład” shows. */
  readonly parts: readonly string[];
  readonly search: SearchWords;
}

/** The words the group entries take: each group's name by category and the original's name, its
 *  tooltips, and the words the catalogue names kinds and categories by. */
type GroupWords = Pick<
  EditorMessages['objects'],
  'groupNames' | 'groupTip' | 'groupLevelsTip' | 'categories' | 'groups' | 'names'
>;

/** The name of group `name` of `category` in the author's language; the original's where the catalogue
 *  has none. */
function groupName(words: GroupWords, category: ObjectCategory, name: string): string {
  const names: Readonly<Partial<Record<string, Readonly<Partial<Record<string, string>>>>>> =
    words.groupNames;
  return names[category]?.[name] ?? name;
}

/**
 * The entries of `groups` whose graphics the catalogue lists (`byName`), in the groups' order: a group of
 * one graphic is named as that graphic's entry is and says which of its levels it draws; one of several
 * by its name, saying which graphics. Search finds it by its name, the original's, and its graphics'
 * labels and names.
 */
export function groupEntries(
  groups: readonly LandscapeGroup[],
  byName: ReadonlyMap<string, LandscapeEntry>,
  words: GroupWords,
): readonly GroupEntry[] {
  return groups.flatMap((group): GroupEntry[] => {
    const covered = group.items.flatMap((item) => byName.get(item.kind.name) ?? []);
    const heaviest = group.items.reduce((best, item) => (item.weight > best.weight ? item : best));
    const face = byName.get(heaviest.kind.name);
    if (face === undefined || covered.length !== group.items.length) return [];
    const shown = [...new Set(covered)];
    const label = shown.length === 1 ? face.label : groupName(words, group.category, group.name);
    const sowing = groupSowing(group, familyOf);
    const parts = sowing.parts.map((part) => {
      const first = byName.get(part.draws?.[0]?.name ?? '');
      return (first === undefined ? null : familyWordOf(first.kind.name, words.names)) ?? first?.label ?? '';
    });
    const kinds = shown.map((entry) => entry.label).join(', ');
    const category = words.categories[group.category];
    const section = face.group === null ? '' : words.groups[face.group];
    return [
      {
        thing: 'group',
        group,
        label,
        tip:
          shown.length === 1
            ? formatMessage(words.groupLevelsTip, {
                levels: [...new Set(group.items.map(({ level }) => level))].sort((a, b) => a - b).join(', '),
              })
            : formatMessage(words.groupTip, { kinds }),
        covers: new Set(shown.map((entry) => entry.kind.name)),
        face,
        sowing,
        parts,
        search: {
          name: textWords(`${label} ${group.name}`),
          graphic: textWords(`${kinds} ${shown.map((entry) => entry.kind.name).join(' ')}`),
          category: textWords(`${category.label} ${category.words} ${section}`),
        },
      },
    ];
  });
}
