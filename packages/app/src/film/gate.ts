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
  /** Hands `events` on to `proceed`. A batch that raised a rule's film goes on whole once its films
   *  ended, in order, and every later batch waits behind it. */
  events(events: readonly SimEvent[], proceed: Proceed): void;
  /** Whether a film holds events back, which a save taken now would lose. */
  holding(): boolean;
  /** Settles once no film holds events back, or the world ended. */
  opened(): Promise<void>;
}

const isFilm = (event: SimEvent): event is MissionFilmEvent => event.kind === 'missionFilm';

/**
 * The single-player gate of a rule's film. Nothing the film's pass raised acts under the film, before
 * it in the batch or after it: an exit, a sub-map's travel or return, a campaign's closing film, a
 * briefing page, another film. Every kind waits, so no event that ends or leaves the map can slip past.
 * A film that cannot play opens the gate as one that ended.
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

  // Past the frame that raised them there is no caller to throw to, and the batches behind still go.
  const passOn = (events: readonly SimEvent[], proceed: Proceed): void => {
    try {
      proceed(events);
    } catch (error) {
      diag.error('film', `events a rule film held failed: ${String(error)}`);
    }
  };
  const open = (events: readonly SimEvent[], proceed: Proceed): void => {
    if (deps.signal.aborted) return;
    pending = false;
    deps.release();
    passOn(events, proceed);
    while (!pending && queued.length > 0 && !deps.signal.aborted) {
      const next = queued.shift();
      if (next !== undefined) route(next.events, next.proceed, passOn);
    }
    if (!pending) settle();
  };
  const shut = (events: readonly SimEvent[], films: readonly MissionFilmEvent[], proceed: Proceed): void => {
    pending = true;
    deps.hold();
    const play = async (): Promise<void> => {
      for (const film of films) {
        if (deps.signal.aborted) return;
        try {
          await deps.play(film);
        } catch (error) {
          diag.warn('film', `rule film ${film.film} failed: ${String(error)}`);
        }
      }
      open(events, proceed);
    };
    void play();
  };
  const route = (events: readonly SimEvent[], proceed: Proceed, pass: typeof passOn): void => {
    const films = events.filter(isFilm);
    if (films.length === 0) pass(events, proceed);
    else shut([...events], films, proceed);
  };
  // A held batch is a copy: the caller's list is its frame's, which the next frame fills anew.
  const handle = (events: readonly SimEvent[], proceed: Proceed): void => {
    if (deps.signal.aborted) return;
    if (pending) queued.push({ events: [...events], proceed });
    // A batch without a film goes on in its own frame, which hears what it throws.
    else route(events, proceed, (batch, to) => to(batch));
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
