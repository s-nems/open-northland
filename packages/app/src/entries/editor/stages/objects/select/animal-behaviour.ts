import { ANIMAL_FLAG } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { setAnimalFlag, sharedAnimalFlag } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { behaviourView, type SectionView, switchGroups } from '../inspector/parts.js';
import { behaviourSwitch } from '../owned/behaviour.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;
type FlagId = keyof EditorMessages['objects']['select']['animalFlags']['items'];

type GroupId = keyof EditorMessages['objects']['select']['animalFlags']['groups'];

/** The flags of an animal's behaviour word the game honours, in the groups and the order the section
 *  lists them. A flag that is not listed stays as the map wrote it. */
const ANIMAL_FLAG_GROUPS: readonly {
  readonly id: GroupId;
  readonly items: readonly { readonly id: FlagId; readonly flag: number }[];
}[] = [
  {
    id: 'place',
    items: [
      { id: 'fixedPlace', flag: ANIMAL_FLAG.FIXED_WORK_CENTER },
      { id: 'staysClose', flag: ANIMAL_FLAG.NARROW_STAY_RANGE },
    ],
  },
  {
    id: 'life',
    items: [
      { id: 'neverBreeds', flag: ANIMAL_FLAG.NEVER_BREEDS },
      { id: 'takesNoDamage', flag: ANIMAL_FLAG.TAKES_NO_DAMAGE },
    ],
  },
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
    const set = (flag: number, on: boolean): void =>
      commitDocumentEdit(deps.model, deps.history, {
        stage: 'objects',
        subMap: scope.subMap,
        step: { key: 'objects.steps.animalBehaviour', params: { count: animals.length } },
        swaps: [
          {
            document: 'script',
            subMap: scope.subMap,
            base: scope.script,
            next: setAnimalFlag(scope.script, ids, flag, on),
            parts: ['units'],
          },
        ],
      });
    const flags = ANIMAL_FLAG_GROUPS.flatMap((group) => group.items);
    const on = flags.filter(({ flag }) => {
      const held = sharedAnimalFlag(animals, flag);
      return held.kind === 'mixed' || held.value;
    }).length;
    return behaviourView(
      own.title,
      on,
      switchGroups(
        ANIMAL_FLAG_GROUPS.map((group) => ({
          title: own.groups[group.id],
          switches: group.items.map(({ id, flag }) =>
            behaviourSwitch(
              own.items[id],
              deps.words.objects.properties.behaviours.mixed,
              `${KEY}.${id}`,
              sharedAnimalFlag(animals, flag),
              (next) => set(flag, next),
            ),
          ),
        })),
      ),
      'animalBehaviour',
    );
  };
}
