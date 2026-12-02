import type { ScriptDocument } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { setSpecies } from '@open-northland/editor/objects';
import { setTip } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { HerdEntry } from '../catalogue-entries.js';
import { inspectorRow, type SectionView } from '../inspector/parts.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;

/** The key of the species' control, which the keyboard finds again once it is drawn anew. */
const KEY = 'animal.species';

export interface AnimalIdentityDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose animals the section edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  /** The species „Postaw” places. */
  readonly herds: readonly HerdEntry[];
  /** The game's name of an animal species by its slug. */
  readonly speciesLabel: (species: string) => string;
}

/** „Tożsamość” of an animal: „Gatunek”, the species „Postaw” places, the animal kept where it stands with
 *  its owner, group and behaviour; each change one undo step. */
export function animalIdentitySection(deps: AnimalIdentityDeps): (animal: Animal) => SectionView {
  const { scope } = deps;
  const own = deps.words.objects.properties.identity;
  return (animal) => {
    const entries = deps.herds.map(({ species, label }) => ({ id: species, label }));
    if (!deps.herds.some(({ species }) => species === animal.species))
      entries.push({ id: animal.species, label: deps.speciesLabel(animal.species) });
    const pick = dropdownControl<string>({
      label: own.species,
      className: 'on-res-select',
      entries,
      active: animal.species,
      onPick(species) {
        commitDocumentEdit(deps.model, deps.history, {
          stage: 'objects',
          subMap: scope.subMap,
          step: { key: 'objects.steps.species', params: { kind: deps.speciesLabel(species) } },
          swaps: [
            {
              document: 'script',
              subMap: scope.subMap,
              base: scope.script,
              next: setSpecies(scope.script, animal.id, species),
              parts: ['units'],
            },
          ],
        });
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEY);
    setTip(pick.button, own.speciesTip);
    return { id: 'identity', title: own.title, rows: [inspectorRow(own.species, [pick.root])] };
  };
}
