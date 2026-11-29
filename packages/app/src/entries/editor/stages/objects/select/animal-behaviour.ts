import { ANIMAL_FLAG } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { setAnimalFlag, sharedAnimalFlag } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { SectionView } from '../inspector/parts.js';
import { behaviourSwitch } from '../owned/behaviour.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;
type FlagId = keyof EditorMessages['objects']['select']['animalFlags']['items'];

/** The flags of an animal's behaviour word the game honours, in the order the section lists them. A flag
 *  that is not listed stays as the map wrote it. */
const ANIMAL_FLAGS: readonly { readonly id: FlagId; readonly flag: number }[] = [
  { id: 'fixedPlace', flag: ANIMAL_FLAG.FIXED_WORK_CENTER },
  { id: 'staysClose', flag: ANIMAL_FLAG.NARROW_STAY_RANGE },
  { id: 'neverBreeds', flag: ANIMAL_FLAG.NEVER_BREEDS },
  { id: 'takesNoDamage', flag: ANIMAL_FLAG.TAKES_NO_DAMAGE },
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
    return {
      id: 'animalBehaviour',
      title: own.title,
      ...(animals.length > 1 ? { count: animals.length } : {}),
      rows: ANIMAL_FLAGS.map(({ id, flag }) =>
        behaviourSwitch(
          own.items[id],
          deps.words.objects.properties.behaviours.mixed,
          `${KEY}.${id}`,
          sharedAnimalFlag(animals, flag),
          (on) =>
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
            }),
        ),
      ),
    };
  };
}
