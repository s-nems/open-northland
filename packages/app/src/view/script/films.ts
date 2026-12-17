import type { FilmSoundSource, MusicSilencer } from '@open-northland/client-shell/film/sound';
import type { FilmRoom, FilmSize } from '@open-northland/client-shell/film/stage';
import type { MapFilmFiles } from '@open-northland/content/map-source/films';
import type { MapTextLanguage } from '@open-northland/data';
import type { SimEvent } from '@open-northland/sim';
import { minimapReserve } from '@open-northland/ui/layout/minimap-reserve';
import { filmWindowRoom } from '@open-northland/ui/layout/regions';
import { createFilmGate, type FilmGate, type MissionFilmEvent } from '../../film/gate.js';
import { createFilmTurns, type MapFilmEnd, playMapFilm } from '../../film/map-film.js';
import type { BookFilms } from '../../hud/dom/mission-book/index.js';
import type { PauseHolds } from '../runtime/pause-holds.js';

/** The pause hold of the gate a rule's film shuts in single player. */
const GATE_HOLDER = 'film';
/** The pause hold of a poster's film in single player; each play holds under its own key, so a film
 *  that ends another never takes the newer one's hold with it. */
const POSTER_HOLDER = 'posterFilm';

type Proceed = (events: readonly SimEvent[]) => void;

export interface ScriptFilmsDeps {
  /** The map's films; absent, a rule's film passes over and a poster is a plain picture. */
  readonly files: MapFilmFiles | undefined;
  /** The HUD plane the films play over. */
  readonly plane: HTMLElement;
  /** `single`: a rule's film stops the clock and holds what follows it; `shared`: it plays in a window
   *  beside the running game; `replay`: a rule plays none. */
  readonly clock: 'single' | 'shared' | 'replay';
  /** False plays no rule's film, as it opens no briefing page. */
  readonly showBriefings: boolean;
  /** The viewer's seat; null watches every seat. */
  readonly seat: () => number | null;
  /** The language the viewer reads the map's texts in, which picks the subtitles. */
  readonly language: () => MapTextLanguage;
  readonly sound: Promise<FilmSoundSource>;
  readonly silenceMusic?: MusicSilencer;
  /** Stops a briefing narration, which no film plays over. */
  readonly stopNarration: () => void;
  readonly pauses: Pick<PauseHolds, 'hold' | 'holdStopped' | 'release'>;
  /** Holds the match's verdict back while a film plays or holds events. */
  readonly suspendVerdict: (suspended: boolean) => void;
  readonly signal: AbortSignal;
}

/** The films a running map's rules and mission book play. */
export interface ScriptFilms {
  /** A frame's events on their way to `proceed`: through the gate in single player, straight on
   *  elsewhere, with a shared clock's rule films started beside them. */
  events(events: readonly SimEvent[], proceed: Proceed): void;
  /** Whether a rule's film holds events back, which a save taken now would lose. */
  holding(): boolean;
  /** Settles once no rule's film holds events back, or the world ended. */
  opened(): Promise<void>;
  readonly book: BookFilms;
  /** Plays the campaign's film in its turn among the map's; rejects where `play` throws, so the
   *  campaign can offer its retry. */
  campaign(play: (signal: AbortSignal) => Promise<unknown>): Promise<void>;
  /** Bumped when a try to play a film found this copy of the map without it. */
  version(): number;
}

/**
 * A rule's film plays for its seat, or every seat's for a viewer of no seat, as music a rule plays
 * once does. One film plays at a time: in single player at full size over the paused game, with a
 * shared clock in a window beside the centre while the game runs on, one more waiting at most. A
 * poster's film plays at once over the book and another poster's; in single player it waits behind a
 * rule's or the campaign's, and a rule's gate stays shut until it ended too.
 */
export function createScriptFilms(deps: ScriptFilmsDeps): ScriptFilms {
  const { files } = deps;
  const turns = createFilmTurns(deps.signal);
  const missing = new Set<string>();
  let missingVersion = 0;
  let gateHeld = false;
  let postersPlaying = 0;
  let posterPlays = 0;
  const single = deps.clock !== 'shared';
  const syncVerdict = (): void => deps.suspendVerdict(gateHeld || postersPlaying > 0);
  const besideCentre: FilmRoom = (frame) => {
    const room = filmWindowRoom(frame, minimapReserve(deps.plane));
    return { left: room.x, top: room.y, width: room.w, height: room.h };
  };

  const play = async (
    id: string,
    size: FilmSize,
    room: FilmRoom | undefined,
    signal: AbortSignal,
    returnFocus?: Element | null,
  ): Promise<MapFilmEnd> => {
    if (files === undefined) return 'missing';
    deps.stopNarration();
    const sound = await deps.sound;
    const end = await playMapFilm(
      files,
      id,
      {
        host: { kind: 'hud', plane: deps.plane },
        size,
        ...(room === undefined ? {} : { room }),
        sound,
        ...(deps.silenceMusic === undefined ? {} : { silenceMusic: deps.silenceMusic }),
        ...(returnFocus === undefined ? {} : { returnFocus }),
        language: deps.language(),
      },
      signal,
    );
    if (end === 'missing' && !missing.has(id)) {
      missing.add(id);
      missingVersion++;
    }
    return end;
  };

  /** Plays a rule's film where this viewer is to see it; one that is not this viewer's passes. */
  const ruleFilm = async (event: MissionFilmEvent): Promise<MapFilmEnd | 'passed'> => {
    const id = files?.idAt(event.film) ?? null;
    const seat = deps.seat();
    if (!deps.showBriefings || id === null || (event.seat !== null && event.seat !== seat)) return 'passed';
    return single
      ? turns.next('rule', (signal) => play(id, 'full', undefined, signal))
      : turns.next('rule', (signal) => play(id, 'window', besideCentre, signal));
  };

  const gate: FilmGate | null =
    deps.clock === 'single'
      ? createFilmGate({
          // A poster opened under the rule's film plays before the gate opens, so nothing held acts
          // under it.
          play: async (event) => {
            await ruleFilm(event);
            await turns.idle();
          },
          hold: () => {
            // The frame loop stopped the clock on the film's tick, under a running game.
            deps.pauses.holdStopped(GATE_HOLDER);
            gateHeld = true;
            syncVerdict();
          },
          release: () => {
            deps.pauses.release(GATE_HOLDER);
            gateHeld = false;
            syncVerdict();
          },
          signal: deps.signal,
        })
      : null;

  return {
    events(events, proceed) {
      if (gate !== null) {
        gate.events(events, proceed);
        return;
      }
      proceed(events);
      if (deps.clock !== 'shared') return;
      for (const event of events) if (event.kind === 'missionFilm') void ruleFilm(event);
    },
    holding: () => gate?.holding() === true,
    opened: () => gate?.opened() ?? Promise.resolve(),
    book: {
      label: (id) => files?.label(id),
      missing: (id) => missing.has(id) || files?.lacks(id) === true,
      play(id) {
        if (deps.signal.aborted) return;
        // Focus goes back to the poster pressed, though a film before this one moved it meanwhile.
        const poster = document.activeElement;
        if (!single) {
          void turns.now('poster', (signal) => play(id, 'window', undefined, signal, poster));
          return;
        }
        const owner = `${POSTER_HOLDER}${++posterPlays}`;
        deps.pauses.hold(owner);
        postersPlaying++;
        syncVerdict();
        const turn = (signal: AbortSignal): Promise<MapFilmEnd> =>
          play(id, 'full', undefined, signal, poster);
        const playing = turns.playing();
        void (
          playing === null || playing === 'poster' ? turns.now('poster', turn) : turns.next('poster', turn)
        ).finally(() => {
          deps.pauses.release(owner);
          postersPlaying--;
          syncVerdict();
        });
      },
    },
    async campaign(playCampaign) {
      // The turns end a throwing turn `failed`; the campaign needs the error itself.
      const outcome: { failure?: { readonly error: unknown } } = {};
      await turns.next('campaign', async (signal) => {
        deps.stopNarration();
        try {
          await playCampaign(signal);
        } catch (error) {
          outcome.failure = { error };
        }
        return 'ended';
      });
      if (outcome.failure !== undefined) throw outcome.failure.error;
    },
    version: () => missingVersion,
  };
}
