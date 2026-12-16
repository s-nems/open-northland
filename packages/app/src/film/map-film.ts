import {
  type FilmBounds,
  type FilmEnd,
  type FilmSpec,
  playFilm,
} from '@open-northland/client-shell/film/player';
import type { FilmSubtitles } from '@open-northland/client-shell/film/subtitles';
import type { MapFilmFiles } from '@open-northland/content/map-source/films';
import { LANGUAGE_INFO, type MapTextLanguage, textReadingOrder } from '@open-northland/data';
import { MAX_FILM_HEIGHT, MAX_FILM_WIDTH } from '@open-northland/map-format';

/** How a map's film ended: as the player tells, missing where this copy of the map lacks it or holds no
 *  film a map stores, or replaced while it waited behind another. */
export type MapFilmEnd = FilmEnd | 'missing' | 'replaced';

/** The largest picture a map's film holds. */
const MAP_FILM_BOUNDS: FilmBounds = { width: MAX_FILM_WIDTH, height: MAX_FILM_HEIGHT };

/**
 * Film `id`'s subtitles for a viewer reading `language`: its tracks in the viewer's reading order,
 * shown from the start where one is in the viewer's language or a language its readers fall back to
 * first, since the language the film speaks is the author's and unknown here.
 */
export function mapFilmSubtitles(files: MapFilmFiles, id: string, language: MapTextLanguage): FilmSubtitles {
  const held = new Set(files.subtitleLanguages(id));
  const order = textReadingOrder(language).filter((each) => held.has(each));
  const near = [language, ...(LANGUAGE_INFO[language].fallbacks ?? [])];
  return {
    tracks: order.map((each) => ({ language: each, text: (signal) => files.subtitles(id, each, signal) })),
    visible: near.some((each) => held.has(each)),
  };
}

/** What a map's film plays over and how loud, as `playFilm` takes it. */
export type MapFilmStage = Pick<FilmSpec, 'host' | 'size' | 'room' | 'sound' | 'silenceMusic'> & {
  readonly language: MapTextLanguage;
};

/** Reads film `id` from the map's files and plays it, then releases what it read. */
export async function playMapFilm(
  files: MapFilmFiles,
  id: string,
  stage: MapFilmStage,
  signal: AbortSignal,
): Promise<MapFilmEnd> {
  const file = await files.load(id, signal);
  if (signal.aborted) {
    file?.release();
    return 'aborted';
  }
  if (file === null) return 'missing';
  const title = files.label(id);
  try {
    return await playFilm({
      source: { kind: 'file', url: file.url },
      ...(file.picture === undefined ? {} : { picture: file.picture }),
      host: stage.host,
      size: stage.size,
      ...(stage.room === undefined ? {} : { room: stage.room }),
      ...(title === undefined ? {} : { title }),
      subtitles: mapFilmSubtitles(files, id, stage.language),
      bounds: MAP_FILM_BOUNDS,
      sound: stage.sound,
      ...(stage.silenceMusic === undefined ? {} : { silenceMusic: stage.silenceMusic }),
      signal,
    });
  } finally {
    file.release();
  }
}

/** One film's turn: it plays until `signal` ends it. */
export type FilmTurn = (signal: AbortSignal) => Promise<MapFilmEnd>;

/** Films take turns on the page, one at a time. */
export interface FilmTurns {
  /** Plays `turn` at once, ending the film that plays; a film waiting behind that one still follows. */
  now(turn: FilmTurn): Promise<MapFilmEnd>;
  /** Plays `turn` once the film that plays ends. One film waits at most: a newer one takes the waiting
   *  one's place, which ends `replaced`. */
  next(turn: FilmTurn): Promise<MapFilmEnd>;
}

/** Turns over one page until `signal` ends them all: the playing film aborts, a waiting one never
 *  starts. A turn that throws ends `failed`. */
export function createFilmTurns(signal: AbortSignal): FilmTurns {
  let playing: AbortController | null = null;
  let waiting: { readonly turn: FilmTurn; readonly resolve: (end: MapFilmEnd) => void } | null = null;
  signal.addEventListener('abort', () => {
    playing?.abort();
    waiting?.resolve('aborted');
    waiting = null;
  });
  const start = (turn: FilmTurn): Promise<MapFilmEnd> => {
    const mine = new AbortController();
    playing?.abort();
    playing = mine;
    if (signal.aborted) mine.abort();
    return Promise.resolve()
      .then(() => turn(mine.signal))
      .catch((): MapFilmEnd => 'failed')
      .finally(() => {
        if (playing !== mine) return;
        playing = null;
        const after = waiting;
        waiting = null;
        if (after !== null) void start(after.turn).then(after.resolve);
      });
  };
  return {
    now: start,
    next(turn) {
      if (playing === null) return start(turn);
      waiting?.resolve('replaced');
      return new Promise((resolve) => {
        waiting = { turn, resolve };
      });
    },
  };
}
