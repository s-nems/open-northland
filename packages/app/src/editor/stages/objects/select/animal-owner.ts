import type { Seat } from '@open-northland/data';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { setAnimalOwner, sharedAnimalOwner } from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../shell/note.js';
import type { HerdEntry } from '../catalogue/entries.js';
import { createOwnerChips } from '../inspector/owner-chips.js';
import { inspectorRow, type SectionView } from '../inspector/parts.js';
import type { OwnerChoice } from '../options/options.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;

/** The key of the chips, which the keyboard finds again once they are drawn anew. */
const KEY = 'animal.owner';

export interface AnimalOwnerDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose animals the row edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  /** The players an animal may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** The species „Postaw” places by slug, the ones the game lets a player own. */
  readonly herds: ReadonlyMap<string, HerdEntry>;
}

/**
 * „Właściciel” of the selected animals: „dzikie” and a chip per player the match holds, none pressed where
 * they differ, and under them what an owner changes in the game, which differs for livestock; each pick one
 * undo step for all of them. `caption` names the row. Null where one of them is of a species the game
 * spawns no animal of, which keeps the owner its map gave it.
 */
export function animalOwnerRow(
  deps: AnimalOwnerDeps,
): (animals: readonly Animal[], caption: string) => HTMLElement | null {
  const { scope } = deps;
  const own = deps.words.objects.options;
  const chips = createOwnerChips(deps.words.objects, own.owner, KEY);
  return (animals, caption) => {
    const species = animals.map((animal) => deps.herds.get(animal.species));
    if (animals.length === 0 || species.some((entry) => entry === undefined)) return null;
    const ids = new Set(animals.map((animal) => animal.id));
    const held = sharedAnimalOwner(animals);
    const give = (seat: Seat | 'wild') => () =>
      commitDocumentEdit(deps.model, deps.history, {
        stage: 'objects',
        subMap: scope.subMap,
        step: { key: 'objects.steps.animalOwner', params: { count: animals.length } },
        swaps: [
          {
            document: 'script',
            subMap: scope.subMap,
            base: scope.script,
            next: setAnimalOwner(scope.script, ids, seat),
            parts: ['units'],
          },
        ],
      });
    const pressed = (seat: Seat | 'wild'): boolean => held.kind === 'same' && held.value === seat;
    // A closed player is not in the match; an animal the map gave one still shows whose it is.
    const players = deps.owners().filter((owner) => !owner.closed || pressed(owner.seat));
    chips.show([
      {
        choice: { label: own.wildAnimal, tip: own.wildAnimalTip },
        checked: pressed('wild'),
        pick: give('wild'),
      },
      ...players.map((choice) => ({ choice, checked: pressed(choice.seat), pick: give(choice.seat) })),
    ]);
    const owned = held.kind === 'mixed' || held.value !== 'wild';
    const kinds = new Set(species.map((entry) => entry?.livestock === true));
    const notes = owned
      ? [...kinds].map((livestock) => noteLine(livestock ? own.ownedLivestock : own.ownedBeast))
      : [];
    return inspectorRow(caption, [chips.element, ...notes]);
  };
}

/** The same row as the section „Podstawy” of a selection that holds animals; null as the row is. */
export function animalOwnerSection(
  deps: AnimalOwnerDeps,
): (animals: readonly Animal[], caption: string) => SectionView | null {
  const row = animalOwnerRow(deps);
  return (animals, caption) => {
    const shown = row(animals, caption);
    return shown === null
      ? null
      : { id: 'basics', title: deps.words.objects.properties.basics, rows: [shown] };
  };
}
