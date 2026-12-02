import type { GroundTable } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { placeAnimals, placeLandscapeObject, placeShoal } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import type { ObjectsMap } from '../map.js';
import type { OwnedPlacing } from '../owned/placing.js';
import type { Placing } from './place-tool.js';
import type { PlaceTrials, Trial } from './trials.js';

export interface PlacementDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly grounds: GroundTable;
  /** How a building, a person, a vehicle or a signpost is put on the map. */
  readonly owned: OwnedPlacing;
  readonly map: Pick<ObjectsMap, 'units'>;
  /** Whether „Zastępuj” is on: a shoal takes the place of the shoal on its node. */
  readonly replaces: () => boolean;
  readonly trials: Pick<PlaceTrials, 'ownedTrial' | 'herdPlan' | 'unitRefusal' | 'landscapeText'>;
  readonly toast: (text: string) => void;
}

/** Place what `placing` names at `at` as `found` found it, as one undo step; why it placed nothing in
 *  words, null where it placed. */
export type PlaceAt = (at: Tile, placing: Placing, found: Trial) => string | null;

/** One click's placement of „Postaw”, of each kind as the documents hold it. */
export function createPlacement(deps: PlacementDeps): PlaceAt {
  const { words, model, scope, map, trials } = deps;
  return (at, placing, found) => {
    const { entry, level } = placing;
    const node = { hx: at.col, hy: at.row };
    if (entry.thing === 'owned') {
      const { unit } = trials.ownedTrial(at, entry, placing);
      const trial = unit === null ? null : deps.owned.place(unit, node, found.cleared);
      if (trial === null) return words.refusals.taken;
      if ('refusal' in trial) return trial.refusal;
      commitDocumentEdit(model, deps.history, {
        stage: 'objects',
        subMap: scope.subMap,
        step: { key: 'objects.steps.place', params: { kind: entry.label } },
        swaps: [
          {
            document: 'script',
            subMap: scope.subMap,
            base: scope.script,
            next: trial.script,
            parts: ['units'],
          },
        ],
      });
      map.units.hold(trial.placed);
      return null;
    }
    if (entry.thing === 'shoal') {
      const name = { key: 'objects.steps.shoal', params: { count: level } };
      const step = { name, stage: 'objects' } as const;
      const shoal = { ...node, count: level };
      const refusal = placeShoal(
        model,
        deps.history,
        scope.subMap,
        deps.grounds,
        shoal,
        step,
        deps.replaces(),
      );
      return refusal === null ? null : trials.unitRefusal(refusal);
    }
    if (entry.thing === 'herd') {
      const nodes = trials.herdPlan(at, level, found);
      // One animal is a placing like any other kind's.
      const name =
        nodes.length === 1
          ? { key: 'objects.steps.place', params: { kind: entry.label } }
          : { key: 'objects.steps.herd', params: { kind: entry.label, count: nodes.length } };
      const before = scope.script.units.length;
      const refusal = placeAnimals(
        model,
        deps.history,
        scope.subMap,
        nodes.map((node) => ({ ...node, species: entry.species, seat: placing.owner ?? undefined })),
        { name, stage: 'objects' },
      );
      if (refusal !== null) return trials.unitRefusal(refusal);
      // A species the world shown has no animal of shows as marks until the world built next has it.
      map.units.hold(scope.script.units.slice(before));
      if (nodes.length < level)
        deps.toast(formatMessage(words.herdPartial, { placed: nodes.length, asked: level }));
      return null;
    }
    const step = {
      name: { key: 'objects.steps.place', params: { kind: entry.label } },
      stage: 'objects',
    } as const;
    const place = { ...node, level, owner: placing.owner };
    const refusal = placeLandscapeObject(
      model,
      deps.history,
      scope.subMap,
      deps.grounds,
      entry.kind,
      place,
      step,
      found.cover,
    );
    return refusal === null ? null : trials.landscapeText(at, refusal);
  };
}
