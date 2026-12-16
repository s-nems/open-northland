import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import { apartNodes, heldSpacingCells, placeOver } from '@open-northland/editor/objects';
import { components } from '@open-northland/sim';
import { nodeBounds, type Tile } from '@open-northland/world-view/picking';
import { nodesAlong } from '../../../brush/path.js';
import type { CatalogueEntry } from '../catalogue/entries.js';
import type { Placing } from './place-tool.js';
import type { Placement } from './placement.js';
import type { PlaceTrials } from './trials.js';

export interface HeldPlacingDeps {
  readonly model: MapModel;
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly trials: Pick<PlaceTrials, 'trialAt' | 'herdPlan'>;
  readonly placement: Placement;
  /** What a press or a drag on node `at` places. */
  readonly placing: (at: Tile) => Placing;
  /** Run the tool's own edit of the map. */
  readonly ownEdit: <T>(edit: () => T) => T;
}

/** A held press of „Postaw” placing singly: one copy under the press, and another on each node the drag
 *  passes where one may stand clear of every copy before it; all of them one undo step. */
export interface HeldPlacing {
  /** The pointer moved on to node `to`: the nodes on its way are tried in turn. Returns the node of the
   *  last copy it placed, or null for none. */
  reach(to: Tile): Tile | null;
  /** How many copies the press placed so far. */
  readonly placed: number;
  /** Why the press's own node took nothing, null where it did. */
  readonly pressRefusal: string | null;
  /** The button came up: every copy stays as one undo step. */
  end(): void;
  /** Esc or the right button took the press back: no copy stays and no step is left. */
  cancel(): void;
}

/** What a try of a copy on a node came to: placed, left out to keep the copies apart or off what stands
 *  there, or refused with the reason in words. */
type Tried = 'placed' | 'skipped' | { readonly refusal: string };

/** How far apart the game keeps a player's signposts, in cells: its spacing in hexes, two to a cell. */
const SIGNPOST_SPACING_CELLS = components.SIGNPOST_SPACING_NODES / HALF_CELLS_PER_CELL;

/** The cells a held press keeps between the copies of `entry`: a signpost as the game spaces them. */
const spacingOf = (entry: CatalogueEntry): number =>
  entry.thing === 'owned' && entry.kind === 'signpost' ? SIGNPOST_SPACING_CELLS : heldSpacingCells(entry);

/** Press „Postaw” on node `at`: the first copy is placed there, where it may stand. */
export function pressPlacing(deps: HeldPlacingDeps, at: Tile): HeldPlacing {
  const { history, trials, placement } = deps;
  const first = deps.placing(at);
  const { entry } = first;
  const apart = apartNodes(spacingOf(entry));
  const bounds = nodeBounds(deps.scope.terrain);
  let open = false;
  /** Set once the press ended, or a try threw and closed its step: nothing more is placed. */
  let ended = false;
  let placed = 0;
  /** The step name of the first copy placed, which a press of one copy keeps. */
  let firstName: CatalogueText | undefined;
  let pointer = at;
  /** Place a copy on `node`, where it stands clear of the copies before it and, for a herd of the drag,
   *  with every animal of it. What „Zastępuj” takes off goes in the same step, but never a unit, which
   *  a single click asks about first. */
  const tryAt = (node: Tile, pressed: boolean): Tried => {
    const spot = { hx: node.col, hy: node.row };
    if (!apart.clear(spot)) return 'skipped';
    const placing = deps.placing(node);
    const trial = trials.trialAt(node, placing);
    if (trial.refusal !== null) return { refusal: trial.refusal };
    const { replaced, cleared } = trial;
    if (cleared.units.size > 0) return 'skipped';
    const { level } = placing;
    if (!pressed && placing.entry.thing === 'herd' && trials.herdPlan(node, level, trial).length < level)
      return 'skipped';
    const name =
      replaced === null
        ? placement.stepOf(node, placing, trial)
        : { key: 'objects.steps.replace', params: { kind: placing.entry.label, old: replaced.text } };
    if (!open) {
      history.begin(name);
      open = true;
    }
    let missed: string | null = null;
    const place = (): boolean => {
      missed = placement.place(node, placing, trial);
      return missed === null;
    };
    const step = { name, stage: 'objects' } as const;
    deps.ownEdit(() => placeOver(deps.model, history, deps.scope.subMap, cleared, step, place));
    if (missed !== null) return { refusal: missed };
    apart.add(spot);
    placed++;
    firstName ??= name;
    return 'placed';
  };
  const close = (): void => {
    ended = true;
    if (!open) return;
    open = false;
    history.end(
      placed > 1
        ? { key: 'objects.steps.places', params: { kind: first.drawnFrom ?? entry.label, count: placed } }
        : firstName,
    );
  };
  /** Run tries of the press; one that throws ends the press with what it placed, so no step stays open. */
  const guarded = <T>(tries: () => T): T => {
    try {
      return tries();
    } catch (error) {
      close();
      throw error;
    }
  };
  const pressed = guarded(() => tryAt(at, true));
  return {
    reach(to) {
      let last: Tile | null = null;
      if (ended) return last;
      const way = nodesAlong(
        { column: pointer.col, row: pointer.row },
        { column: to.col, row: to.row },
        bounds,
      );
      pointer = to;
      guarded(() => {
        for (const { column, row } of way) {
          const node = { col: column, row };
          if (tryAt(node, false) === 'placed') last = node;
        }
      });
      return last;
    },
    get placed() {
      return placed;
    },
    pressRefusal: typeof pressed === 'object' ? pressed.refusal : null,
    end: close,
    cancel() {
      ended = true;
      if (!open) return;
      open = false;
      history.cancel();
    },
  };
}
