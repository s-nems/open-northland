import type { OwnedKindOf, OwnedUnit } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PlayerChoices } from '../../players/choices.js';
import { buildingName, personName } from '../../players/view.js';

/** How the Objects stage names the buildings, people, vehicles and signposts of the map. */
export interface OwnedNames {
  /** The key the census counts and finds a unit under, one per name the game gives it. */
  readonly kindOf: OwnedKindOf;
  /** The game's name of the units of a key {@link kindOf} gave. */
  label(kind: string): string;
  /** A unit by the game's name for what it is: a building by its type, a person by trade, a vehicle by
   *  type; one the content lacks as „<name> (nie ma w grze)”. */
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
  /** A monster by its people and trade, which it counts apart from the men of its trade by, and any
   *  other person by his trade. */
  const personKey = (person: Extract<OwnedUnit, { kind: 'person' }>): string => {
    if (person.noPeople === true) return NO_PEOPLE_KIND;
    const monster = choices.monsters.some(({ tribe, job }) => tribe === person.tribe && job === person.job);
    return monster ? `${person.tribe}:${person.job}` : person.job;
  };
  /** The name of each key given so far: units under one key share their name. */
  const labels = new Map<string, string>();
  return {
    kindOf(unit) {
      // A building by its type, so the records of one type in every tribe count as one kind.
      const what =
        unit.kind === 'building'
          ? (choices.houseType(unit.house, unit.level)?.building ?? `${unit.house}@${unit.level}`)
          : unit.kind === 'person'
            ? personKey(unit)
            : unit.kind === 'vehicle'
              ? unit.vehicleType
              : '';
      const key = `${unit.kind}:${what}`;
      if (!labels.has(key)) labels.set(key, unitName(unit));
      return key;
    },
    label: (kind) => labels.get(kind) ?? kind,
    unitName,
  };
}
