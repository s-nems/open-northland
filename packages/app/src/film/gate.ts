import { diag } from '@open-northland/platform/log';
import type { SimEvent } from '@open-northland/sim';

export type MissionFilmEvent = Extract<SimEvent, { readonly kind: 'missionFilm' }>;
type Proceed = (events: readonly SimEvent[]) => void;

export interface FilmGateDeps {
  /** Plays a rule's film, or passes it over where this viewer is not to see it; however it settles,
   *  the gate opens. */
  readonly play: (film: MissionFilmEvent) => Promise<unknown>;
  /** The gate holds events from now on: the clock is stopped and the verdict waits. */
  readonly hold: () => void;
  /** The gate opens; the events it held go on right after. */
  readonly release: () => void;
  /** The world's lifetime: once it ends, nothing the gate holds goes on. */
  readonly signal: AbortSignal;
}

export interface FilmGate {
  /** Hands `events` on to `proceed`, up to and with a rule's film; what follows it, in that batch and
   *  every later one, waits for the film's end, in order. */
  events(events: readonly SimEvent[], proceed: Proceed): void;
  /** Whether a film holds events back, which a save taken now would lose. */
  holding(): boolean;
  /** Settles once no film holds events back, or the world ended. */
  opened(): Promise<void>;
}

/**
 * The single-player gate of a rule's film: whatever the same pass and the passes after it raised (an
 * exit, a sub-map's travel or return, briefing pages, further films, a campaign's closing film) waits
 * until the film ends or is skipped. A film that cannot play opens the gate as one that ended.
 */
export function createFilmGate(deps: FilmGateDeps): FilmGate {
  let pending = false;
  const queued: { readonly events: readonly SimEvent[]; readonly proceed: Proceed }[] = [];
  let waiters: (() => void)[] = [];
  const settle = (): void => {
    const settled = waiters;
    waiters = [];
    for (const waiter of settled) waiter();
  };
  deps.signal.addEventListener('abort', settle, { once: true });

  const open = (rest: readonly SimEvent[], proceed: Proceed): void => {
    if (deps.signal.aborted) return;
    pending = false;
    deps.release();
    if (rest.length > 0) handle(rest, proceed);
    while (!pending && queued.length > 0 && !deps.signal.aborted) {
      const next = queued.shift();
      if (next !== undefined) handle(next.events, next.proceed);
    }
    if (!pending) settle();
  };
  const handle = (events: readonly SimEvent[], proceed: Proceed): void => {
    if (deps.signal.aborted) return;
    if (pending) {
      queued.push({ events: [...events], proceed });
      return;
    }
    const at = events.findIndex((event) => event.kind === 'missionFilm');
    const film = events[at];
    if (film?.kind !== 'missionFilm') {
      proceed(events);
      return;
    }
    const rest = events.slice(at + 1);
    pending = true;
    deps.hold();
    // Started before the batch's head goes on, so a head that throws still leaves the gate to open;
    // the film itself starts only after it.
    void Promise.resolve()
      .then(() => deps.play(film))
      .catch((error: unknown) => diag.warn('film', `rule film ${film.film} failed: ${String(error)}`))
      .finally(() => open(rest, proceed));
    proceed(events.slice(0, at + 1));
  };

  return {
    events: handle,
    holding: () => pending,
    opened: () =>
      !pending || deps.signal.aborted
        ? Promise.resolve()
        : new Promise((resolve) => {
            waiters.push(resolve);
          }),
  };
}
