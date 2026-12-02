import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import { type ErasedObjects, type NewOwnedUnit, replaceObjects } from '@open-northland/editor/objects';
import type { HeadquartersTest } from '@open-northland/editor/players';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { askAboutGroups } from '../group-question.js';

/** A click of „Postaw” with „Zastępuj”: what it takes off in the same step, named `step`; the unit of a
 *  seat it stands, null for another kind; the placement, whether it placed; and what follows it, the
 *  words of why it placed nothing where it did not. */
export interface Replacement {
  readonly cleared: ErasedObjects;
  readonly step: CatalogueText;
  readonly unit: NewOwnedUnit | null;
  readonly place: () => boolean;
  readonly placed: () => void;
  readonly failed: () => void;
}

export interface AskingReplacementDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly isHeadquarters: HeadquartersTest;
  /** The interface scale of the editor's plane, which a question takes. */
  readonly scale: () => number;
  /** A question closed: the keyboard goes back to the panel. */
  readonly keyboardBack: () => void;
}

/** Run a replacement's placement and take off what it clears as one undo step, asking first where a unit
 *  goes as „Gumka” asks. */
export function askingReplacement(deps: AskingReplacementDeps): (replacement: Replacement) => void {
  const { model, scope } = deps;
  return ({ cleared, step: name, unit, place, placed, failed }) => {
    const step = { name, stage: 'objects' } as const;
    const commit = (chosen: ErasedObjects): void => {
      if (replaceObjects(model, deps.history, scope.subMap, chosen, step, place)) placed();
      else failed();
    };
    if (cleared.units.size === 0) {
      commit(cleared);
      return;
    }
    // A headquarters in place of its seat's own keeps that seat's start.
    const seat = unit?.kind === 'building' && deps.isHeadquarters(unit.house, unit.level) ? unit.seat : null;
    askAboutGroups({
      words: deps.words,
      scope,
      language: model.meta.language,
      objects: cleared,
      count: cleared.nodes.size + cleared.shoals.size + cleared.units.size,
      action: 'remove',
      whole: true,
      ...(seat === null ? {} : { keeps: new Set([seat]) }),
      isHeadquarters: deps.isHeadquarters,
      scale: deps.scale(),
      confirmed: commit,
      closed: deps.keyboardBack,
    });
  };
}
