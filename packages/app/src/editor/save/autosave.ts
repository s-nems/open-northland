import { mayRetry } from './protocol.js';
import type { MapSaver, SaveOutcome } from './saver.js';

/** Editor design values. An autosave starts this long after the last change of the
 *  map, so a burst of small edits saves once; a save of a large map takes a few hundred ms in the
 *  worker. */
export const AUTOSAVE_QUIET_MS = 2_000;
/** Under continuous work an autosave starts at the latest this long after the first change it has
 *  not stored, which bounds the work a crash can lose. */
export const AUTOSAVE_LONGEST_MS = 30_000;

/** The timers an autosave waits with. */
export interface AutosaveClock {
  now(): number;
  /** Runs `run` after `ms`; the answer cancels it. */
  after(ms: number, run: () => void): () => void;
}

export interface AutosaveDeps {
  readonly saver: Pick<MapSaver, 'stored' | 'unsaved' | 'status' | 'failure' | 'save'>;
  /** Calls `listener` after each change of the map; the answer stops it. */
  readonly changes: (listener: () => void) => () => void;
  /** Whether an edit is under way: a stroke or a drag with a button held, the editor held still, or
   *  typing a field has not committed. */
  readonly busy: () => boolean;
  readonly clock: AutosaveClock;
  /** Whether the author's „Autozapis” is on as the map opens. */
  readonly on: boolean;
  /** Told how each autosave ended. */
  readonly ended: (outcome: SaveOutcome) => void;
}

/** The autosave of the open map. */
export interface Autosave {
  /** Saves at once what no save stored, unless an edit is under way; null when nothing was saved. */
  now(): Promise<SaveOutcome | null>;
  /** Turns the autosave on or off; turned on, it saves what no save stored after a quiet spell. */
  turn(on: boolean): void;
  dispose(): void;
}

/**
 * Saves the open map on its own: `AUTOSAVE_QUIET_MS` after its last change,
 * and under continuous work at the latest `AUTOSAVE_LONGEST_MS` after the first change no save
 * stored. It saves only a map the library holds, so a copy the author has only looked at never
 * enters the library, and only while it holds unsaved changes. It never starts during an edit or
 * beside a running save: it looks again a quiet spell later. A store's refusal is tried again on the
 * same cadence after the next change, never in a loop; a map stored as another's or gone since is not
 * tried again, since the same write would be refused. Turned off, it writes nothing.
 */
export function createAutosave(deps: AutosaveDeps): Autosave {
  const { saver, clock } = deps;
  /** When the first change no autosave started on came, and the last change. */
  let firstChange: number | null = null;
  let lastChange = 0;
  let cancel: (() => void) | null = null;
  let on = deps.on;

  const wanted = (): boolean => on && saver.stored && saver.unsaved && mayRetry(saver.failure);

  /** When the next autosave is due by the changes alone. */
  const due = (): number =>
    Math.min(lastChange + AUTOSAVE_QUIET_MS, (firstChange ?? lastChange) + AUTOSAVE_LONGEST_MS);
  const wait = (ms: number): void => {
    cancel?.();
    cancel = clock.after(Math.max(0, ms), fire);
  };
  const save = async (): Promise<SaveOutcome> => {
    firstChange = null;
    const outcome = await saver.save();
    deps.ended(outcome);
    return outcome;
  };
  function fire(): void {
    cancel = null;
    if (!wanted()) {
      firstChange = null;
      return;
    }
    const left = due() - clock.now();
    if (left > 0) wait(left);
    else if (deps.busy() || saver.status === 'saving') wait(AUTOSAVE_QUIET_MS);
    else void save();
  }
  // A stroke changes the map many times a second: a change moves the due time, and the timer
  // already waiting reads it when it fires.
  const stop = deps.changes(() => {
    if (!on) return;
    const now = clock.now();
    lastChange = now;
    firstChange ??= now;
    if (cancel === null) wait(due() - now);
  });

  return {
    now() {
      if (!wanted() || deps.busy()) return Promise.resolve(null);
      cancel?.();
      cancel = null;
      return save();
    },
    turn(next) {
      on = next;
      cancel?.();
      cancel = null;
      firstChange = null;
      if (!on) return;
      // Changes made while it was off count as made now.
      lastChange = clock.now();
      firstChange = lastChange;
      wait(AUTOSAVE_QUIET_MS);
    },
    dispose() {
      stop();
      cancel?.();
      cancel = null;
    },
  };
}

/** The window's timers. */
export const windowClock: AutosaveClock = {
  now: () => performance.now(),
  after(ms, run) {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  },
};
