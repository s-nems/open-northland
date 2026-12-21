import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type AnimalSwitch,
  commitUnitsEdit,
  setAnimalTrait,
  sharedAnimalTrait,
} from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../i18n/index.js';
import { behaviourView, type SectionView, switchGroups } from '../inspector/parts.js';
import { behaviourSwitch } from '../owned/behaviour.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;
type FlagId = keyof EditorMessages['objects']['select']['animalFlags']['items'];

type GroupId = keyof EditorMessages['objects']['select']['animalFlags']['groups'];

/** The traits and flags of an animal the game honours, in the groups and the order the section lists them, each
 *  under its own words. A trait that is not listed stays as the map wrote it. */
const ANIMAL_TRAIT_GROUPS: readonly {
  readonly id: GroupId;
  readonly items: readonly (FlagId & AnimalSwitch)[];
}[] = [
  { id: 'place', items: ['fixedPlace', 'staysClose', 'holdsPlace'] },
  { id: 'life', items: ['neverBreeds', 'takesNoDamage'] },
];
/** The key of the switches, which the keyboard finds again once they are drawn anew. */
const KEY = 'animal.behaviour';

export interface AnimalBehaviourDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose animals the section edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
}

/**
 * „Zachowanie” of the selected animals: a switch per flag the game honours, „(różne)” where the animals
 * differ; each edit one undo step for all of them. Null without an animal.
 */
export function animalBehaviourSection(
  deps: AnimalBehaviourDeps,
): (animals: readonly Animal[]) => SectionView | null {
  const { scope } = deps;
  const own = deps.words.objects.select.animalFlags;
  return (animals) => {
    if (animals.length === 0) return null;
    const ids = new Set(animals.map((animal) => animal.id));
    const set = (trait: AnimalSwitch, on: boolean): void =>
      commitUnitsEdit(
        deps.model,
        deps.history,
        scope,
        { key: 'objects.steps.animalBehaviour', params: { count: animals.length } },
        setAnimalTrait(scope.script, ids, trait, on),
      );
    // Only a wild animal holds its place, so the switch leaves a selection holding one a seat owns.
    const offered = (trait: AnimalSwitch): boolean =>
      trait !== 'holdsPlace' || animals.every((animal) => animal.seat === 'wild');
    const groups = ANIMAL_TRAIT_GROUPS.map((group) => ({ ...group, items: group.items.filter(offered) }));
    const traits = groups.flatMap((group) => group.items);
    const on = traits.filter((trait) => {
      const held = sharedAnimalTrait(animals, trait);
      return held.kind === 'mixed' || held.value;
    }).length;
    return behaviourView(
      own.title,
      on,
      switchGroups(
        groups.map((group) => ({
          title: own.groups[group.id],
          switches: group.items.map((trait) =>
            behaviourSwitch(
              own.items[trait],
              deps.words.objects.properties.behaviours.mixed,
              `${KEY}.${trait}`,
              sharedAnimalTrait(animals, trait),
              (next) => set(trait, next),
            ),
          ),
        })),
      ),
      'animalBehaviour',
    );
  };
}
