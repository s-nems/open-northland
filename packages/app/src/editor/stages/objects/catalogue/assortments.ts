import {
  type Assortment,
  assortmentKey,
  departmentOf,
  kindGrounds,
  type LandscapePart,
  type ObjectDepartment,
  SECTION_PARTS,
  type SectionPart,
  SHOAL_FISH,
} from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { compareLabels, formatMessage, type PluralForms } from '../../../../i18n/index.js';
import { textWords } from '../../../controls/search-words.js';
import { placeWords } from './catalogue.js';
import type { LandscapeEntry, SearchWords } from './entries.js';
import { familyWordOf } from './names.js';

/** A set as „Postaw” offers it: one choice whose every placement, singly or with the brush, draws one of
 *  the things it places. */
export interface AssortmentEntry {
  readonly thing: 'assortment';
  readonly assortment: Assortment;
  readonly label: string;
  /** What it draws, for its tooltip. */
  readonly tip: string;
  /** The labels of its sowing's parts, by index, which „Skład” shows. */
  readonly parts: readonly string[];
  /** How many things a stroke of it sowed, by plural form. */
  readonly count: PluralForms;
  /** What it places, as the brush says where it does not grow or lie: ours in its own word, a pack set by
   *  its section. */
  readonly things: string;
  /** Whether it places deposits a mine takes, which „Nieskończone złoże” offers. */
  readonly deposit: boolean;
  /** Whether „Tylko tam, gdzie to rośnie” knows where it grows: where one of its graphics grows is known. */
  readonly habitat: boolean;
  /** Whether „Różny wiek” draws growth: one of its plants grows in stages. */
  readonly grows: boolean;
  /** Whether every graphic it places stands only on water, which the brush does not sow. */
  readonly waterOnly: boolean;
  readonly search: SearchWords;
}

/** The words the set entries take. */
type AssortmentWords = Pick<
  EditorMessages['objects'],
  | 'setNames'
  | 'setWords'
  | 'setTip'
  | 'sets'
  | 'scatter'
  | 'count'
  | 'departments'
  | 'sections'
  | 'parts'
  | 'names'
>;

/** A table of the pack's sets by department and the name the list gives. */
type PackSetTable = Readonly<Partial<Record<string, Readonly<Partial<Record<string, string>>>>>>;

/** The name of the pack's set `name` of `department` in the author's words; the list's own name where
 *  the catalogue has none. */
function packName(words: AssortmentWords, department: ObjectDepartment, name: string): string {
  const names: PackSetTable = words.setNames;
  return names[department]?.[name] ?? name;
}

/** The everyday words a search finds the pack's set `name` of `department` by, beside its name. */
function packWords(words: AssortmentWords, department: ObjectDepartment, name: string): string {
  const table: PackSetTable = words.setWords;
  return table[department]?.[name] ?? '';
}

/** The graphics a landscape part may draw on any ground, each once, in its order. */
const partGraphics = (part: LandscapePart): readonly string[] => [
  ...new Set([...(part.draws ?? []).map(({ name }) => name), ...Object.values(part.kinds).flat()]),
];

/** The labels „Skład” gives a set's landscape parts: a part's own word, the heading of the place its
 *  graphics gather from, else its first graphic's family word; its first graphic's label where another
 *  part's family word is the same. */
function partLabels(
  parts: readonly LandscapePart[],
  words: AssortmentWords,
  byName: ReadonlyMap<string, LandscapeEntry>,
): readonly string[] {
  const firstLabel = (part: LandscapePart): string => {
    const [first = ''] = partGraphics(part);
    return byName.get(first)?.label ?? first;
  };
  const labels = parts.map((part) => {
    if (part.word !== undefined) return words.scatter.parts[part.word];
    const { place } = part;
    if (place !== undefined) return isSectionPart(place) ? words.parts[place] : words.sections[place].label;
    const [first = ''] = partGraphics(part);
    return familyWordOf(first, words.names) ?? firstLabel(part);
  });
  return labels.map((label, at) => {
    const part = parts[at];
    return labels.indexOf(label) === labels.lastIndexOf(label) || part === undefined
      ? label
      : firstLabel(part);
  });
}

const SECTION_PART_NAMES: ReadonlySet<string> = new Set(Object.values(SECTION_PARTS).flat());
const isSectionPart = (place: string): place is SectionPart => SECTION_PART_NAMES.has(place);

/**
 * The entries of `assortments` whose graphics the catalogue lists (`byName`), the sets of more families
 * or species first, then by label: ours in our words, the pack's by the name the catalogue gives it. Its
 * tooltip names what it draws, „Skład” its parts. Search finds it by its name, the list's, its graphics'
 * labels and names and the words of its place.
 */
export function assortmentEntries(
  assortments: readonly Assortment[],
  byName: ReadonlyMap<string, LandscapeEntry>,
  words: AssortmentWords,
  speciesLabel: (species: string) => string,
  locale: string,
): readonly AssortmentEntry[] {
  const entries = assortments.flatMap((assortment): AssortmentEntry[] => {
    const { sowing, section } = assortment;
    const graphics =
      sowing.sows === 'landscape' ? [...new Set(sowing.parts.flatMap((part) => partGraphics(part)))] : [];
    const listed = graphics.flatMap((name) => byName.get(name) ?? []);
    // A set of a graphic the catalogue does not list is left out.
    if (listed.length !== graphics.length) return [];
    const parts =
      sowing.sows === 'landscape'
        ? partLabels(sowing.parts, words, byName)
        : sowing.sows === 'herds'
          ? sowing.parts.map((part) => speciesLabel(part.species))
          : [];
    const own = assortment.source === 'ours' ? words.scatter.ownSets[assortment.id] : null;
    const label =
      own?.label ??
      (assortment.source === 'pack' ? packName(words, departmentOf(section), assortment.name) : '');
    const kinds = listed.map((entry) => entry.kind);
    const tip =
      own === null
        ? formatMessage(words.setTip, { kinds: parts.join(', ') })
        : formatMessage(own.tip, { fish: SHOAL_FISH.initial });
    const heading = assortment.part === null ? '' : words.parts[assortment.part];
    return [
      {
        thing: 'assortment',
        assortment,
        label,
        tip,
        parts,
        count: own?.count ?? words.count[section],
        things: own?.things ?? words.sections[section].label,
        deposit: listed.some((entry) => entry.level.kind === 'amount'),
        habitat: sowing.sows === 'landscape' && kinds.some((kind) => kindGrounds(kind) !== null),
        grows: kinds.some((kind) => kind.grows && kind.highest > 1),
        waterOnly: kinds.length > 0 && kinds.every((kind) => !kind.ground.anywhere && !kind.ground.land),
        search: {
          name: textWords(
            assortment.source === 'pack'
              ? `${label} ${assortment.name} ${packWords(words, departmentOf(section), assortment.name)}`
              : `${label} ${own?.words ?? ''}`,
          ),
          graphic: textWords(
            `${listed.map((entry) => entry.label).join(' ')} ${graphics.join(' ')} ${parts.join(' ')}`,
          ),
          place: placeWords(words, section, `${heading} ${words.sets}`),
        },
      },
    ];
  });
  const compare = compareLabels(locale);
  return entries.sort(
    (a, b) =>
      b.assortment.breadth - a.assortment.breadth ||
      compare(a.label, b.label) ||
      compare(assortmentKey(a.assortment), assortmentKey(b.assortment)),
  );
}
