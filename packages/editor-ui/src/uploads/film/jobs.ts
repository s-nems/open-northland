import type { AssetId } from '@open-northland/data';
import type { AssetPlace } from '@open-northland/editor/assets';
import type { Page } from '@open-northland/map-format';
import type { FilmConverter } from './converter.js';
import type { ConvertedFilm, FilmOutcome, FilmPoster, FilmStep } from './protocol.js';

/** The block an upload bound for a page aims at: the page as the upload began, which tells whether its
 *  blocks moved since, and the file that block held then. */
export interface PageAim {
  readonly page: Page | undefined;
  readonly held: AssetId | null;
}

/** What a film converts for: a place it enters, with the block a page's place aimed at, or the map's
 *  film it takes the place of. */
export type FilmPurpose =
  | { readonly kind: 'add'; readonly place: AssetPlace; readonly aim: PageAim | null }
  | { readonly kind: 'replace'; readonly film: AssetId };

/** A film that converts: the step it is at and how far into it, from 0 to 1, null before the
 *  converter reports. */
export interface FilmJob {
  readonly key: number;
  readonly name: string;
  readonly purpose: FilmPurpose;
  readonly progress: { readonly step: FilmStep; readonly share: number } | null;
}

/** A converted film that waits for the author to pick the picture it shows before it plays: this
 *  machine drew no still of it. */
export interface PosterWait {
  readonly key: number;
  readonly name: string;
  readonly purpose: FilmPurpose;
  /** Its picture converts. */
  readonly converting: boolean;
}

/** A film the open view enters, or refuses; one without a poster waits in the jobs instead. */
export interface FinishedFilm {
  readonly job: FilmJob;
  readonly file: File;
  readonly outcome: Exclude<FilmOutcome, { readonly kind: 'noPoster' }>;
}

/** Who hears the jobs: the open view's files, which enter each finished film into the map. */
export interface FilmFollower {
  take(done: FinishedFilm): void;
  /** A job started, finished or was cancelled, or a poster wait came, went or moved on. */
  changed(): void;
  /** A job moved on. */
  progressed(): void;
}

/**
 * The films an editing session converts. They outlive the view that started them, so a film goes on
 * converting, or waits for its poster, while the author opens a sub-map; one that finishes with no
 * view to hear it waits for the next. Closing the map ends them all.
 */
export interface FilmJobs {
  readonly converting: readonly FilmJob[];
  readonly waiting: readonly PosterWait[];
  start(file: File, purpose: FilmPurpose): void;
  /** Stops job `key`, which then enters nothing and is heard of no more. */
  cancel(key: number): void;
  /** Marks the picture of the film that waits under `key` as converting; false when no such film
   *  waits or its picture converts already. */
  posterConverting(key: number): boolean;
  /** The film that waits under `key` is heard as converted with `poster`; for null it waits again. */
  posterDone(key: number, poster: FilmPoster | null): void;
  /** Lets the film that waits under `key` go. */
  release(key: number): void;
  /** `follower` hears the jobs from now on, first the films that finished unheard, once the code that
   *  called this has run; until the returned call. */
  follow(follower: FilmFollower): () => void;
  dispose(): void;
}

type HeldWait = PosterWait & { readonly job: FilmJob; readonly file: File; readonly film: ConvertedFilm };

export function createFilmJobs(converter: FilmConverter): FilmJobs {
  let converting: FilmJob[] = [];
  const running = new Map<number, AbortController>();
  let waiting: HeldWait[] = [];
  let unheard: FinishedFilm[] = [];
  let follower: FilmFollower | null = null;
  let next = 0;

  const drop = (key: number): void => {
    converting = converting.filter((job) => job.key !== key);
  };
  const hear = (done: FinishedFilm): void => {
    if (follower === null) unheard.push(done);
    else follower.take(done);
  };

  return {
    get converting() {
      return converting;
    },
    get waiting() {
      return waiting;
    },
    start(file, purpose) {
      const key = next++;
      const controller = new AbortController();
      running.set(key, controller);
      converting = [...converting, { key, name: file.name, purpose, progress: null }];
      const onProgress = (step: FilmStep, share: number): void => {
        if (!running.has(key)) return;
        converting = converting.map((job) => (job.key === key ? { ...job, progress: { step, share } } : job));
        follower?.progressed();
      };
      void converter.convert(file, { signal: controller.signal, onProgress }).then((outcome) => {
        const job = converting.find((each) => each.key === key);
        // A cancelled job left the list when it was cancelled.
        if (!running.delete(key) || job === undefined) return;
        drop(key);
        if (outcome.kind === 'noPoster')
          waiting = [
            ...waiting,
            { key, name: job.name, purpose, converting: false, job, file, film: outcome.film },
          ];
        else hear({ job, file, outcome });
        follower?.changed();
      });
      follower?.changed();
    },
    cancel(key) {
      const controller = running.get(key);
      if (controller === undefined) return;
      running.delete(key);
      controller.abort();
      drop(key);
      follower?.changed();
    },
    posterConverting(key) {
      const wait = waiting.find((each) => each.key === key);
      if (wait === undefined || wait.converting) return false;
      waiting = waiting.map((each) => (each === wait ? { ...each, converting: true } : each));
      follower?.changed();
      return true;
    },
    posterDone(key, poster) {
      const wait = waiting.find((each) => each.key === key);
      if (wait === undefined) return;
      if (poster === null) {
        waiting = waiting.map((each) => (each === wait ? { ...each, converting: false } : each));
      } else {
        waiting = waiting.filter((each) => each !== wait);
        hear({ job: wait.job, file: wait.file, outcome: { kind: 'converted', film: wait.film, poster } });
      }
      follower?.changed();
    },
    release(key) {
      waiting = waiting.filter((each) => each.key !== key);
      follower?.changed();
    },
    follow(heard) {
      follower = heard;
      // The follower is still being built when it asks; it hears what waited once it is.
      queueMicrotask(() => {
        if (follower !== heard || unheard.length === 0) return;
        const finished = unheard;
        unheard = [];
        for (const done of finished) heard.take(done);
        heard.changed();
      });
      return () => {
        if (follower === heard) follower = null;
      };
    },
    dispose() {
      for (const controller of running.values()) controller.abort();
      running.clear();
      converting = [];
      waiting = [];
      unheard = [];
      follower = null;
      converter.dispose();
    },
  };
}
