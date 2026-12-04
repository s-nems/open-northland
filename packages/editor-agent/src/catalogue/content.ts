import { CHEST_TYPE_NAMES, LOGIC_SOUND_NAMES } from '@open-northland/data';
import { type RuleVocabulary, TRAIT_PRESETS } from '@open-northland/editor/rules';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  type MapContentNames,
  PERSON_TRAITS,
} from '@open-northland/map-format';
import type { ContentPort, DisplayedContent, GoodAmount } from '../ports/index.js';
import type { CatalogueEntry, CatalogueSection } from './entry.js';

function named(
  section: CatalogueSection,
  name: string,
  sentence = '',
  terms: readonly string[] = [],
): CatalogueEntry {
  return { section, name, signature: null, sentence, example: null, notes: [], terms, legend: [] };
}

/** How many building types a good's entry names as making it; the rest are counted. */
const MAX_MAKERS = 4;

/** `2 wood`, `flour`. */
const amountText = ({ good, amount }: GoodAmount): string => (amount === 1 ? good : `${amount} ${good}`);

/** `makes flour from wheat; bread from water and flour; worked by miller, carrier`. */
function productionText(production: NonNullable<ReturnType<NonNullable<ContentPort['production']>>>) {
  const recipes = production.recipes.map(({ makes, needs }) => {
    const made = makes.map(amountText).join(' and ');
    return needs.length === 0 ? made : `${made} from ${needs.map(amountText).join(' and ')}`;
  });
  const jobs = production.jobs.length === 0 ? '' : `; worked by ${production.jobs.join(', ')}`;
  return `makes ${recipes.join('; ')}${jobs}`;
}

/** The data pack's names a line field takes, each section after the value type that names it, with the
 *  English name the game shows and what a building type makes where the content port knows them. */
export function contentEntries(
  names: MapContentNames,
  content: Partial<Pick<ContentPort, 'displayName' | 'production' | 'otherNames' | 'people'>> = {},
): readonly CatalogueEntry[] {
  const { displayName, production, otherNames, people } = content;
  const species = new Set(names.species);
  const shown = (
    kind: DisplayedContent,
    slug: string,
    sentence = '',
    terms: readonly string[] = [],
  ): CatalogueEntry => {
    const english = displayName?.(kind, slug);
    const found = [...terms, ...(otherNames?.(kind, slug) ?? [])];
    if (english === undefined || english === '') return named(kind, slug, sentence, found);
    return named(kind, slug, sentence === '' ? english : `${english}, ${sentence}`, [english, ...found]);
  };
  const makers = new Map<string, string[]>();
  const made = new Map<string, readonly string[]>();
  for (const houseType of names.buildings) {
    const goods = [
      ...new Set(
        production?.(houseType)?.recipes.flatMap((recipe) => recipe.makes.map((each) => each.good)) ?? [],
      ),
    ];
    made.set(houseType, goods);
    for (const good of goods) makers.set(good, [...(makers.get(good) ?? []), houseType]);
  }
  const houseType = (slug: string): CatalogueEntry => {
    const makes = production?.(slug);
    if (makes === undefined || makes.recipes.length === 0) return shown('houseType', slug);
    const goods = made.get(slug) ?? [];
    const terms = [...goods, ...goods.flatMap((good) => displayName?.('good', good) ?? [])];
    return shown('houseType', slug, productionText(makes), terms);
  };
  const good = (slug: string): CatalogueEntry => {
    const by = makers.get(slug) ?? [];
    if (by.length === 0) return shown('good', slug);
    const rest = by.length - MAX_MAKERS;
    return shown(
      'good',
      slug,
      `made in ${by.slice(0, MAX_MAKERS).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`,
    );
  };
  return [
    ...names.tribes.map((tribe) =>
      shown('tribe', tribe, species.has(tribe) ? 'an animal species' : 'a civilization or monster'),
    ),
    ...names.jobs.map((job) => {
      // A job a person is played as says the fields a unit or a figure names him by.
      const identity = people?.identityOf(job);
      return shown('job', job, identity === undefined ? '' : JSON.stringify(identity));
    }),
    ...names.vehicles.map((vehicle) => shown('vehicleType', vehicle)),
    ...names.goods.map(good),
    ...names.buildings.map(houseType),
    ...names.buildingLooks.map(({ set, houseType, variant, stages }) => {
      const look = { houseType, set, ...(variant === undefined ? {} : { variant }) };
      const name = `${houseType} of ${set}${variant === undefined ? '' : ` ${variant}`}`;
      const terms = [houseType, set, ...(variant === undefined ? [] : [variant])];
      return named('house', name, `${JSON.stringify(look)}, stages 0-${stages - 1}`, terms);
    }),
  ];
}

/** The names a sound and a chest's contents take, as the format names them. */
export function namedValueEntries(): readonly CatalogueEntry[] {
  return [
    ...LOGIC_SOUND_NAMES.map((sound) => named('sound', sound, '', ['sound'])),
    ...CHEST_TYPE_NAMES.map((contents) => named('chestType', contents, '', ['chest', 'contents'])),
  ];
}

/** The trait names a mask field takes, with the English words for each, and the named presets. */
export function traitEntries(vocabulary: RuleVocabulary): readonly CatalogueEntry[] {
  const words: Readonly<Record<string, string>> = vocabulary.traits;
  const person = Object.keys(PERSON_TRAITS).map((trait) =>
    named('traits', trait, `person trait (personTraits): ${words[trait] ?? trait}`, ['person', 'behavior']),
  );
  const animalWords: Readonly<Record<string, string>> = vocabulary.animalTraits;
  const animal = Object.keys(ANIMAL_TRAITS).map((trait) =>
    named('traits', trait, `animal trait (animalTraits): ${animalWords[trait] ?? trait}`, ['animal']),
  );
  const chestWords: Readonly<Record<string, string>> = vocabulary.chests;
  const chest = Object.keys(CHEST_CONTENTS).map((content) =>
    named('traits', content, `chest content (chestContents): ${chestWords[content] ?? content}`, ['chest']),
  );
  const building = Object.keys(BUILDING_TRAITS).map((trait) =>
    named('traits', trait, 'building trait (buildingTrait)', ['building', 'house']),
  );
  const presets = TRAIT_PRESETS.filter((preset) => preset.traits.length > 1).map((preset) =>
    named(
      'traits',
      preset.name,
      `person trait preset: ${words[preset.name] ?? preset.name}; write ${JSON.stringify(preset.traits)}`,
      ['person', 'preset'],
    ),
  );
  return [...person, ...animal, ...chest, ...building, ...presets];
}
