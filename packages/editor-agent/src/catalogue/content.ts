import { type RuleVocabulary, TRAIT_PRESETS } from '@open-northland/editor/rules';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  type MapContentNames,
  PERSON_TRAITS,
} from '@open-northland/map-format';
import type { CatalogueEntry, CatalogueSection } from './entry.js';

function named(
  section: CatalogueSection,
  name: string,
  sentence = '',
  terms: readonly string[] = [],
): CatalogueEntry {
  return { section, name, signature: null, sentence, example: null, notes: [], terms, legend: [] };
}

/** The data pack's names a line field takes, each section after the value type that names it. */
export function contentEntries(names: MapContentNames): readonly CatalogueEntry[] {
  const species = new Set(names.species);
  return [
    ...names.tribes.map((tribe) =>
      named('tribe', tribe, species.has(tribe) ? 'an animal species' : 'a civilization or monster'),
    ),
    ...names.jobs.map((job) => named('job', job)),
    ...names.vehicles.map((vehicle) => named('vehicleType', vehicle)),
    ...names.goods.map((good) => named('good', good)),
    ...names.buildings.map((houseType) => named('houseType', houseType)),
    ...names.houses.map(({ name, levels }) => named('house', name, `levels ${levels.join(', ')}`)),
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
