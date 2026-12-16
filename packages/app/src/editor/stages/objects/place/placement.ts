import type { CatalogueText } from '@open-northland/editor/model';
import {
  commitUnitsEdit,
  placeAnimals,
  placeLandscapeObject,
  placeShoal,
} from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import type { Tile } from '@open-northland/world-view/picking';
import { writtenFields } from '../catalogue/entries.js';
import type { ObjectsMap } from '../map.js';
import type { PlaceToolDeps, Placing } from './place-tool.js';
import type { PlaceTrials, Trial } from './trials.js';

export type PlacementDeps = Pick<
  PlaceToolDeps,
  'words' | 'model' | 'scope' | 'history' | 'grounds' | 'owned' | 'replaces' | 'toast'
> & {
  readonly map: Pick<ObjectsMap, 'units'>;
  readonly trials: Pick<PlaceTrials, 'ownedTrial' | 'herdPlan' | 'unitRefusal' | 'landscapeText'>;
};

/** One click's placement of „Postaw”, of each kind as the documents hold it. */
export interface Placement {
  /** Place what `placing` names at `at` as `found` found it, as one undo step; why it placed nothing in
   *  words, null where it placed. */
  place(at: Tile, placing: Placing, found: Trial): string | null;
  /** The name of the undo step `place` makes. */
  stepOf(at: Tile, placing: Placing, found: Trial): CatalogueText;
}

export function createPlacement(deps: PlacementDeps): Placement {
  const { words, model, scope, map, trials } = deps;
  const stepOf = (at: Tile, placing: Placing, found: Trial): CatalogueText => {
    const { entry, level } = placing;
    if (entry.thing === 'shoal') return { key: 'objects.steps.shoal', params: { count: level } };
    const count = entry.thing === 'herd' ? trials.herdPlan(at, level, found).length : 1;
    // One animal is a placing like any other kind's.
    return count === 1
      ? { key: 'objects.steps.place', params: { kind: entry.label } }
      : { key: 'objects.steps.herd', params: { kind: entry.label, count } };
  };
  const place = (at: Tile, placing: Placing, found: Trial): string | null => {
    const { entry, level } = placing;
    const node = { hx: at.col, hy: at.row };
    const name = stepOf(at, placing, found);
    if (entry.thing === 'owned') {
      const { unit } = trials.ownedTrial(at, entry, placing);
      const trial = unit === null ? null : deps.owned.place(unit, node, found.cleared);
      if (trial === null) return words.refusals.taken;
      if ('refusal' in trial) return trial.refusal;
      commitUnitsEdit(model, deps.history, scope, name, trial.script);
      map.units.hold(trial.placed);
      return null;
    }
    if (entry.thing === 'shoal') {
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
    const step = { name, stage: 'objects' } as const;
    const object = {
      ...node,
      ...writtenFields(entry.kind, level),
      owner: placing.owner,
      ...(placing.infinite === true ? { infinite: true } : {}),
    };
    const refusal = placeLandscapeObject(
      model,
      deps.history,
      scope.subMap,
      deps.grounds,
      entry.kind,
      object,
      step,
      found.cover,
    );
    return refusal === null ? null : trials.landscapeText(at, refusal);
  };
  return { place, stepOf };
}
