import { houseKey, type OwnedKindOf, type OwnedUnit } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { buildingName, personName } from '../../../units/names.js';

/** How the Objects stage names the buildings, people, monsters, vehicles and signposts of the map. */
export interface OwnedNames {
  /** The key the census counts and finds a unit under, one per name the game gives it. */
  readonly kindOf: OwnedKindOf;
  /** The game's name of the units of a key {@link kindOf} gave. */
  label(kind: string): string;
  /** A unit by the game's name for what it is: a building by its type, a person by trade, a monster by
   *  species, a vehicle by type; one the content lacks as „<name> (nie ma w grze)”. */
  unitName(unit: OwnedUnit): string;
}

export interface OwnedNamesDeps {
  readonly words: EditorMessages;
  readonly choices: PlayerChoices;
  /** The game's name of a vehicle type by its slug; null for one the content lacks. */
  readonly vehicleName: (slug: string) => string | null;
  /** The game's name of a signpost. */
  readonly signpost: string;
}

/** The kind of a man of no people, which no trade's slug spells. */
const NO_PEOPLE_KIND = '(no people)';

export function ownedNames({ words, choices, vehicleName, signpost }: OwnedNamesDeps): OwnedNames {
  const unitName = (unit: OwnedUnit): string => {
    switch (unit.kind) {
      case 'building':
        return buildingName({ words, choices }, unit);
      case 'person':
      case 'monster':
        return personName(words, choices, unit);
      case 'vehicle':
        return (
          vehicleName(unit.vehicleType) ??
          formatMessage(words.rules.addons.form.missingName, { name: unit.vehicleType })
        );
      case 'signpost':
        return signpost;
    }
  };
  /** A person by the trade the content plays him as, whatever his people. */
  const personKey = (person: Extract<OwnedUnit, { kind: 'person' }>): string =>
    person.noPeople === true ? NO_PEOPLE_KIND : (choices.jobOf(person) ?? person.profession);
  const whatOf = (unit: OwnedUnit): string => {
    switch (unit.kind) {
      case 'building':
        // By its type, so the records of one type in every tribe count as one kind.
        return choices.houseType(unit)?.building ?? houseKey(unit);
      case 'person':
        return personKey(unit);
      case 'monster':
        return unit.species;
      case 'vehicle':
        return unit.vehicleType;
      case 'signpost':
        return '';
    }
  };
  /** The name of each key given so far: units under one key share their name. */
  const labels = new Map<string, string>();
  return {
    kindOf(unit) {
      const key = `${unit.kind}:${whatOf(unit)}`;
      if (!labels.has(key)) labels.set(key, unitName(unit));
      return key;
    },
    label: (kind) => labels.get(kind) ?? kind,
    unitName,
  };
}
