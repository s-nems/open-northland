import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { type LatticeNode, placePeople } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import { PREVIEW_UNIT_ID } from '../../../view/unit-preview.js';
import type { OwnedEntry } from '../catalogue-entries.js';
import type { ObjectsMap } from '../map.js';
import type { OwnedPlacing } from '../owned/placing.js';
import { squadPlanner } from '../owned/squad.js';
import type { Placing } from './place-tool.js';
import type { PlaceTrials } from './trials.js';

/** A drag laying people in ranks: the node pressed and the one the pointer is on. */
export interface SquadDrag {
  readonly from: Tile;
  readonly to: Tile;
}

export interface SquadsDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  readonly scope: MapScopeModel;
  readonly history: History;
  /** How a person is put on the map. */
  readonly owned: OwnedPlacing;
  readonly map: Pick<ObjectsMap, 'units' | 'ghost' | 'ownerColour'>;
  readonly ownedTrial: PlaceTrials['ownedTrial'];
  /** Say what the left button does now. */
  readonly tell: (left: string) => void;
  /** A release that laid nothing says why. */
  readonly refused: (reason: string) => void;
  /** Run `edit`, the tool's own change of the map, and hand back what it returned. */
  readonly ownEdit: <T>(edit: () => T) => T;
}

/** A person's drag of „Postaw”, which lays a squad in ranks over the rectangle it spans. */
export interface Squads {
  /** The drag's people as marks on their nodes in the owner's colour, and at the pointer how many of
   *  which kind it lays, or why none. */
  draw(laid: SquadDrag, entry: OwnedEntry, placing: Placing): void;
  /** Lay the people of a drag as one undo step; whether it laid them, after saying why not. */
  lay(laid: SquadDrag, entry: OwnedEntry, placing: Placing): boolean;
}

const nodeOf = (at: Tile): LatticeNode => ({ hx: at.col, hy: at.row });

export function createSquads(deps: SquadsDeps): Squads {
  const { words, scope, map } = deps;
  const planSquad = squadPlanner(deps.owned, () => scope.script);
  /** The people a drag from `laid.from` to `laid.to` lays, or why none: the person `placing` names, and
   *  the nodes the planner lets him stand on. */
  const squadOf = (laid: SquadDrag, entry: OwnedEntry, placing: Placing) => {
    const { unit, refusal } = deps.ownedTrial(laid.from, entry, placing);
    if (unit?.kind !== 'person') return { person: null, cells: [], refusal: refusal ?? words.refusals.taken };
    const plan = planSquad(unit, nodeOf(laid.from), nodeOf(laid.to));
    return { person: unit, ...plan };
  };
  return {
    draw(laid, entry, placing) {
      const { person, cells, refusal } = squadOf(laid, entry, placing);
      const text = formatMessage(words.squad, { count: cells.length, kind: entry.label });
      deps.tell(
        refusal === null
          ? formatMessage(words.mouse.places, { kind: text })
          : formatMessage(words.mouse.refused, { reason: refusal }),
      );
      map.units.hover(
        person === null || refusal !== null
          ? null
          : cells.map((at) => ({ ...person, id: PREVIEW_UNIT_ID, ...at })),
        false,
      );
      map.ghost({
        sprite: null,
        hx: laid.to.col,
        hy: laid.to.row,
        others: [],
        ring: placing.owner === null ? null : map.ownerColour(placing.owner),
        amount: null,
        refusal,
        note: refusal === null ? text : null,
      });
    },
    lay(laid, entry, placing) {
      const { person, cells, refusal } = squadOf(laid, entry, placing);
      if (person === null || refusal !== null) {
        deps.refused(refusal ?? words.refusals.taken);
        return false;
      }
      const laidDown = placePeople(scope.script, person, cells);
      if ('refused' in laidDown) {
        deps.refused(deps.owned.refusalText(laidDown, false));
        return false;
      }
      deps.ownEdit(() =>
        commitDocumentEdit(deps.model, deps.history, {
          stage: 'objects',
          subMap: scope.subMap,
          step: { key: 'objects.steps.squad', params: { kind: entry.label, count: cells.length } },
          swaps: [
            {
              document: 'script',
              subMap: scope.subMap,
              base: scope.script,
              next: laidDown.script,
              parts: ['units'],
            },
          ],
        }),
      );
      map.units.hold(laidDown.placed);
      return true;
    },
  };
}
