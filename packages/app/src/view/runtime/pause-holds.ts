/** The one forced-pause slot the save/load session owns, which several overlays now share. */
export interface ForcedPauseSeam {
  /** `priorPaused` stands in for the clock's own state where the caller knows it better. */
  forcePause(priorPaused?: boolean): void;
  releaseForcedPause(): void;
}

/** A keyed hold over that slot: the sim stays paused while any owner holds it. */
export interface PauseHolds {
  hold(owner: string): void;
  /** Holds a clock a handover stop already paused under a running game, which the last release lets
   *  run again. */
  holdStopped(owner: string): void;
  release(owner: string): void;
  /** True while a hold stops the clock, so a speed press cannot run the game behind its overlay. */
  isHeld(): boolean;
}

/** Owners hold and release independently, so a menu closing over an open sheet leaves the sheet's hold
 *  in place; the seam is forced on the first hold and released on the last. A shared clock is nobody's to
 *  hold, so there `stopsClock` is false and a hold never refuses the seat's own pause requests. */
export function createPauseHolds(seam: ForcedPauseSeam, stopsClock: boolean): PauseHolds {
  const owners = new Set<string>();
  const take = (owner: string, priorPaused?: boolean): void => {
    if (owners.size === 0) seam.forcePause(priorPaused);
    owners.add(owner);
  };
  return {
    hold: (owner) => take(owner),
    holdStopped: (owner) => take(owner, false),
    release(owner): void {
      if (!owners.delete(owner)) return;
      if (owners.size === 0) seam.releaseForcedPause();
    },
    isHeld: () => stopsClock && owners.size > 0,
  };
}
