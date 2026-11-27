import type { SubMapId } from '@open-northland/data/map-format';
import type { ShellLanding, ShellNotice } from '../shell/index.js';
import type { MapCentre } from './camera.js';

/** Where a view opens: the main map or sub-map it shows, over the cells the view before showed at its
 *  zoom or where its address says for none, what the shell says as it opens and where it takes the
 *  author. */
export interface Reopening {
  readonly subMap: SubMapId | null;
  readonly camera: MapCentre | null;
  readonly notice: ShellNotice | null;
  readonly landing: ShellLanding | null;
}

export interface ReopenDeps {
  /** Builds the view where `reopening` says; false when missing content halted the boot with the
   *  game's notice. */
  readonly show: (reopening: Reopening) => Promise<boolean>;
  /** Takes back what asked for the new view: the step that put the terrain in place, or the switch to
   *  another scope. */
  readonly takeBack: () => void;
  /** Says that no view of the map could be built, with the way back to the menu. */
  readonly halt: () => void;
  readonly warn: (message: string) => void;
}

/**
 * Builds the view `next` asks for: the terrain a step put in place, or another scope of the map. A
 * build that fails takes back what asked for it and builds the view before it, opening at `restored`,
 * whose notice says so; one that fails again halts. Answers whether a view of the map stands.
 */
export async function reopenView(next: Reopening, restored: Reopening, deps: ReopenDeps): Promise<boolean> {
  try {
    return await deps.show(next);
  } catch (error) {
    deps.warn(`the view of the map was not built (${String(error)})`);
  }
  deps.takeBack();
  try {
    return await deps.show(restored);
  } catch (error) {
    deps.warn(`the view of the map was not built again (${String(error)})`);
    deps.halt();
    return false;
  }
}

/**
 * Requests to build the view anew, of which the last one made within a task is built once that task
 * ends: a step that takes the shown sub-map away names itself after the view heard the sub-map go.
 * A request made after the build began goes unheard, since the view it asks of is gone.
 */
export function lastRequestOfTask<Request>(build: (request: Request) => void): (request: Request) => void {
  let pending: { readonly request: Request } | null = null;
  let begun = false;
  return (request) => {
    if (begun) return;
    const first = pending === null;
    pending = { request };
    if (!first) return;
    setTimeout(() => {
      begun = true;
      if (pending !== null) build(pending.request);
    });
  };
}
