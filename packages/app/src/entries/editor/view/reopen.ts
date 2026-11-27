import type { ShellNotice } from '../shell/index.js';
import type { MapCentre } from './camera.js';

/** Where a view built anew opens: over the same cells as the view before, at its zoom, and what the
 *  shell says. */
export interface Reopening {
  readonly camera: MapCentre;
  readonly notice: ShellNotice;
}

export interface ReopenDeps {
  /** Builds the view where `reopening` says; false when missing content halted the boot with the
   *  game's notice. */
  readonly show: (reopening: Reopening) => Promise<boolean>;
  /** Takes back the step that put the terrain in place. */
  readonly takeBack: () => void;
  /** Says that no view of the map could be built, with the way back to the menu. */
  readonly halt: () => void;
  readonly warn: (message: string) => void;
}

/**
 * Builds the view of the terrain a step put in place, opening at `next`. A build that fails takes the
 * step back and builds the view of the map before it, opening at `restored`, whose notice says so; one
 * that fails again halts. Answers whether a view of the map stands.
 */
export async function reopenView(next: Reopening, restored: Reopening, deps: ReopenDeps): Promise<boolean> {
  try {
    return await deps.show(next);
  } catch (error) {
    deps.warn(`the view of the map at its new size was not built (${String(error)})`);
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
