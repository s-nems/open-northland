import type { AssetId } from '@open-northland/data';
import type { AssetPlace } from '@open-northland/editor/assets';
import type { FilmConverter } from './converter.js';
import type { FilmOutcome, FilmStep } from './protocol.js';

/** What a film converts for: a place it enters, or the map's film it takes the place of. */
export type FilmPurpose =
  | { readonly kind: 'add'; readonly place: AssetPlace }
  | { readonly kind: 'replace'; readonly film: AssetId };

/** A film that converts: the step it is at and how far into it, from 0 to 1, null before the
 *  converter reports. */
export interface FilmJob {
  readonly key: number;
  readonly name: string;
  readonly purpose: FilmPurpose;
  readonly progress: { readonly step: FilmStep; readonly share: number } | null;
}

export interface FinishedFilm {
  readonly job: FilmJob;
  readonly file: File;
  readonly outcome: FilmOutcome;
}

/** Who hears the jobs: the open view's files, which enter each finished film into the map. */
export interface FilmFollower {
  take(done: FinishedFilm): void;
  /** A job started, finished or was cancelled. */
  changed(): void;
  /** A job moved on. */
  progressed(): void;
}

/**
 * The films an editing session converts. They outlive the view that started them, so a film goes on
 * converting while the author opens a sub-map; one that finishes with no view to hear it waits for the
 * next. Closing the map ends them all.
 */
export interface FilmJobs {
  readonly converting: readonly FilmJob[];
  start(file: File, purpose: FilmPurpose): void;
  /** Stops job `key`, which then enters nothing and is heard of no more. */
  cancel(key: number): void;
  /** `follower` hears the jobs from now on, first the films that finished unheard; until the returned
   *  call. */
  follow(follower: FilmFollower): () => void;
  dispose(): void;
}

export function createFilmJobs(converter: FilmConverter): FilmJobs {
  let converting: FilmJob[] = [];
  const running = new Map<number, AbortController>();
  let unheard: FinishedFilm[] = [];
  let follower: FilmFollower | null = null;
  let next = 0;

  const drop = (key: number): void => {
    converting = converting.filter((job) => job.key !== key);
  };

  return {
    get converting() {
      return converting;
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
        const done = { job, file, outcome };
        if (follower === null) unheard.push(done);
        else follower.take(done);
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
    follow(heard) {
      follower = heard;
      const waiting = unheard;
      unheard = [];
      for (const done of waiting) heard.take(done);
      if (waiting.length > 0) heard.changed();
      return () => {
        if (follower === heard) follower = null;
      };
    },
    dispose() {
      for (const controller of running.values()) controller.abort();
      running.clear();
      converting = [];
      unheard = [];
      follower = null;
      converter.dispose();
    },
  };
}
