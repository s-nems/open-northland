import type { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import type { PlacementGround, PlacementPort } from '@open-northland/editor-agent/ports';
import type { FootprintOf } from '../units/start-ground.js';
import { builtFromCurrent } from '../view/world/documents.js';
import { BUSY_POLL_MS, BUSY_WAIT_MS, type BusySource, sleep } from './busy.js';
import { type ObjectNameOf, type PlacementWorld, placementGround } from './placement.js';
import type { ScopeWorlds } from './scope-worlds.js';
import type { AgentViewSource } from './view.js';

/** What the placement reads of the page beside the map. */
export interface LivePlacementDeps<C extends object> {
  readonly model: MapModel;
  /** The view the player looks at; null while one is built. */
  readonly view: () => AgentViewSource<C> | null;
  /** Resolves once the view shown drew every edit told so far, its newest world included, or once
   *  another view replaces it. */
  readonly settled: () => Promise<void>;
  /** What the player holds open, which keeps an edit of the ground from ending. */
  readonly busy: BusySource;
  /** The worlds of the scopes no view shows, built on what the view loaded. */
  readonly scopes: ScopeWorlds<C>;
  readonly footprint: FootprintOf;
  /** The terrain's name of each landscape graphic, which names what takes a node. */
  readonly objectName?: ObjectNameOf;
  readonly houseOf: PlacementPort['houseOf'];
  readonly sails: PlacementPort['sails'];
}

const scopeWord = (scope: SubMapId | null): string => (scope === null ? 'main' : scope);

/**
 * The agent's placement on the worlds the page builds: the scope the view shows on the view's newest
 * world, once the view drew every edit and that world is of the documents as they stand; any other
 * scope on a world built for it off the main thread. A world that lags its documents is never read.
 */
export function livePlacement<C extends object>(deps: LivePlacementDeps<C>): PlacementPort {
  const { model } = deps;
  const grounds = new WeakMap<PlacementWorld, PlacementGround>();
  const groundOf = (world: PlacementWorld): PlacementGround => {
    const known = grounds.get(world);
    if (known !== undefined) return known;
    const made = placementGround(world, deps.footprint, deps.objectName);
    grounds.set(world, made);
    return made;
  };
  let unavailable = 'No map view is shown yet.';
  const refuse = (why: string): null => {
    unavailable = why;
    return null;
  };
  return {
    async ground(scope) {
      for (let waited = 0; ; waited += BUSY_POLL_MS) {
        await deps.settled();
        const view = deps.view();
        if (view === null) return refuse('No map view is shown: the editor is building one.');
        if (view.scope !== scope) {
          const built = await deps.scopes.current(scope, view.content);
          if (built !== null && builtFromCurrent(model, scope, built.documents)) return groundOf(built.world);
          return refuse(
            `The editor could not build the ground of scope ${scopeWord(scope)} as it stands. Ask the player to open that scope in the editor.`,
          );
        }
        deps.scopes.release(scope);
        const { world, documents } = view.newestWorld();
        if (builtFromCurrent(model, scope, documents)) return groundOf(world);
        // An edit the player holds open has not asked for its world yet.
        if (deps.busy() === null || waited >= BUSY_WAIT_MS)
          return refuse(
            `The ground of scope ${scopeWord(scope)} is being rebuilt after an edit, or its documents build no world.`,
          );
        await sleep(BUSY_POLL_MS);
      }
    },
    get unavailable() {
      return unavailable;
    },
    houseOf: deps.houseOf,
    sails: deps.sails,
  };
}
