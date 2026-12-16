import { type AssetId, LANGUAGES, type Language } from '@open-northland/data';
import {
  type AssetPlace,
  addAsset,
  defaultAssetLabel,
  replaceAsset,
  setFilmSubtitles,
} from '@open-northland/editor/assets';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { countText, formatMessage } from '@open-northland/i18n';
import { type Asset, assetIdOf } from '@open-northland/map-format';
import type { UploadConverter } from '../../../uploads/convert.js';
import type { FilmJob, FilmJobs, FilmPurpose, FinishedFilm } from '../../../uploads/film/jobs.js';
import type { ConvertedFilm, FilmPoster } from '../../../uploads/film/protocol.js';
import { convertSubtitles } from '../../../uploads/subtitles.js';
import { filmRefusalText, filmText, subtitlesRefusalText } from './film-words.js';
import type { FileSource, RefusalAnchor } from './session.js';
import { type FileWordsContext, refusalText } from './words.js';

/** A converted film that waits for the author to pick the picture it shows before it plays: this
 *  machine drew no still of it. */
export interface PosterWait {
  readonly key: number;
  readonly name: string;
  readonly purpose: FilmPurpose;
  /** Its picture converts. */
  readonly converting: boolean;
}

/** The extensions of the films an upload takes beside any `video/` type. */
const FILM_EXTENSIONS: ReadonlySet<string> = new Set(['mp4', 'm4v', 'mov', 'mkv', 'webm']);
/** The extensions of subtitles, which enter on a film's row alone. */
const SUBTITLES_EXTENSIONS: ReadonlySet<string> = new Set(['srt', 'vtt']);
const extensionOf = (file: File) => file.name.split('.').at(-1)?.toLowerCase() ?? '';

/** Whether `file` reads as a film by its type or name. A WebM of sound alone is read as one too and
 *  enters as a recording once the film's converter finds no picture in it. */
export function isFilmFile(file: File): boolean {
  return file.type.startsWith('video/') || FILM_EXTENSIONS.has(extensionOf(file));
}

export function isSubtitlesFile(file: File): boolean {
  return file.type === 'text/vtt' || SUBTITLES_EXTENSIONS.has(extensionOf(file));
}

export interface FilmUploadsDeps {
  readonly model: MapModel;
  readonly history: History;
  readonly jobs: FilmJobs;
  /** Converts the picture an author picks as a film's poster. */
  readonly pictures: UploadConverter;
  readonly words: () => FileWordsContext;
  readonly nameOf: (asset: Asset) => string;
  readonly sources: Map<AssetId, FileSource>;
  /** The seconds each film lasts, which a conversion tells. */
  readonly lengths: Map<AssetId, number | null>;
  readonly toast: (text: string) => void;
  readonly refuse: (text: string, anchor: RefusalAnchor) => void;
  /** A film or poster wait came or went, or a film moved on. */
  readonly changed: () => void;
  readonly progressed: () => void;
  /** Refusals were added at `anchor`. */
  readonly refused: (anchor: RefusalAnchor) => void;
  readonly landed: (id: AssetId, how: 'added' | 'replaced') => void;
  /** Enters `file` as a recording into `place`: it held sound and no picture. */
  readonly asRecording: (file: File, place: AssetPlace) => void;
}

/** The films of „Pliki” and of a page's film block: their conversions, the poster a film waits for,
 *  and each film's subtitles. */
export interface FilmUploads {
  readonly converting: readonly FilmJob[];
  readonly waiting: readonly PosterWait[];
  start(file: File, purpose: FilmPurpose): void;
  cancel(key: number): void;
  /** Takes `picture` as the poster of the film that waits under `key`. */
  poster(key: number, picture: File): void;
  /** Lets the film that waits under `key` go. */
  drop(key: number): void;
  /** Gives film `film` the subtitles of `file` in `language`, or takes them off for null. */
  subtitles(film: AssetId, language: Language, file: File | null): void;
  dispose(): void;
}

/** Where a refusal about a film of `purpose` shows. */
function anchorOf(purpose: FilmPurpose): RefusalAnchor {
  if (purpose.kind === 'replace') return { kind: 'row', asset: purpose.film };
  return purpose.place.kind === 'list' ? { kind: 'list' } : { kind: 'slot', place: purpose.place };
}

export function createFilmUploads(deps: FilmUploadsDeps): FilmUploads {
  const { model, nameOf } = deps;
  let waiting: (PosterWait & { readonly file: File; readonly film: ConvertedFilm })[] = [];
  let nextWait = 0;

  const refuse = (text: string, anchor: RefusalAnchor, toast: string): void => {
    deps.refuse(text, anchor);
    deps.toast(toast);
    deps.changed();
    deps.refused(anchor);
  };
  const notAdded = (name: string) => formatMessage(deps.words().words.toasts.refused, { name });

  /** Enters `film` with `poster` for `purpose`, in one step. */
  function enter(file: File, purpose: FilmPurpose, film: ConvertedFilm, poster: FilmPoster): void {
    const context = deps.words();
    const posterAsset: Asset = {
      id: assetIdOf(poster.bytes),
      type: poster.type,
      bytes: poster.bytes.length,
      width: poster.width,
      height: poster.height,
    };
    const label = defaultAssetLabel(file.name);
    const filmAsset: Asset = {
      id: assetIdOf(film.bytes),
      type: 'video/webm',
      bytes: film.bytes.length,
      poster: posterAsset.id,
      ...(label === undefined ? {} : { label }),
    };
    const replaced =
      purpose.kind === 'replace' ? model.meta.assets.find((asset) => asset.id === purpose.film) : undefined;
    // A film whose place went meanwhile enters as a film of its own.
    const place: AssetPlace = purpose.kind === 'add' ? purpose.place : { kind: 'list' };
    const known = model.meta.assets.find((asset) => asset.id === filmAsset.id);
    const result =
      replaced === undefined
        ? addAsset(model, filmAsset, place, file.name, [posterAsset])
        : replaceAsset(model, replaced.id, filmAsset, nameOf(replaced), [posterAsset]);
    const anchor = anchorOf(purpose);
    if ('refused' in result) {
      refuse(refusalText(file.name, result.refused, context, 'film'), anchor, notAdded(file.name));
      return;
    }
    model.assetFiles.put({ type: 'video/webm', bytes: film.bytes });
    deps.lengths.set(filmAsset.id, film.seconds);
    model.assetFiles.put({ type: poster.type, bytes: poster.bytes });
    if (!deps.sources.has(filmAsset.id))
      deps.sources.set(filmAsset.id, { name: file.name, bytes: file.size, scaledFrom: null });
    commitDocumentEdit(model, deps.history, result.edit);
    deps.toast(
      known === undefined
        ? filmText(file.name, film, context)
        : formatMessage(context.words.toasts.known, { name: nameOf(known) }),
    );
    deps.changed();
    if (replaced !== undefined) deps.landed(filmAsset.id, 'replaced');
    else if (place.kind === 'list') deps.landed(filmAsset.id, 'added');
  }

  function take({ job, file, outcome }: FinishedFilm): void {
    const { purpose } = job;
    if (outcome.kind === 'converted') {
      enter(file, purpose, outcome.film, outcome.poster);
      return;
    }
    if (outcome.kind === 'noPoster') {
      waiting = [
        ...waiting,
        { key: nextWait++, name: file.name, purpose, converting: false, file, film: outcome.film },
      ];
      deps.changed();
      return;
    }
    const { refusal } = outcome;
    // Sound without a picture dropped on „Pliki” is a recording.
    if (refusal.kind === 'noPicture' && purpose.kind === 'add' && purpose.place.kind === 'list') {
      deps.asRecording(file, purpose.place);
      return;
    }
    const text = filmRefusalText(file.name, refusal, deps.words());
    if (text !== null) refuse(text, anchorOf(purpose), notAdded(file.name));
  }

  const stopFollowing = deps.jobs.follow({
    take,
    changed: deps.changed,
    progressed: deps.progressed,
  });

  const subtitlesNames = (film: Asset, language: Language) => ({
    name: nameOf(film),
    language: deps.words().names[language],
  });

  return {
    get converting() {
      return deps.jobs.converting;
    },
    get waiting() {
      return waiting;
    },
    start(file, purpose) {
      deps.jobs.start(file, purpose);
    },
    cancel(key) {
      deps.jobs.cancel(key);
    },
    poster(key, picture) {
      const wait = waiting.find((each) => each.key === key);
      if (wait === undefined || wait.converting) return;
      waiting = waiting.map((each) => (each === wait ? { ...each, converting: true } : each));
      deps.changed();
      void deps.pictures.convert(picture).then((outcome) => {
        const still = waiting.find((each) => each.key === key);
        if (still === undefined) return;
        if (outcome.kind === 'converted' && outcome.upload.kind === 'picture') {
          waiting = waiting.filter((each) => each.key !== key);
          enter(still.file, still.purpose, still.film, outcome.upload);
          return;
        }
        waiting = waiting.map((each) => (each.key === key ? { ...each, converting: false } : each));
        const context = deps.words();
        const text =
          outcome.kind === 'refused'
            ? refusalText(picture.name, outcome.refusal, context, 'picture')
            : formatMessage(context.words.refusals.notPicture, { name: picture.name });
        refuse(text, anchorOf(still.purpose), notAdded(picture.name));
      });
    },
    drop(key) {
      waiting = waiting.filter((each) => each.key !== key);
      deps.changed();
    },
    subtitles(id, language, file) {
      const film = model.meta.assets.find((asset) => asset.id === id);
      if (film?.type !== 'video/webm') return;
      const anchor: RefusalAnchor = { kind: 'row', asset: id };
      const context = deps.words();
      if (file === null) {
        const removed = setFilmSubtitles(model, id, language, null, subtitlesNames(film, language));
        if ('edit' in removed) commitDocumentEdit(model, deps.history, removed.edit);
        deps.toast(
          formatMessage(context.words.films.toasts.subtitlesRemoved, subtitlesNames(film, language)),
        );
        deps.changed();
        return;
      }
      void file.arrayBuffer().then((buffer) => {
        const now = deps.words();
        const outcome = convertSubtitles(new Uint8Array(buffer), language);
        if (outcome.kind === 'refused') {
          refuse(subtitlesRefusalText(file.name, outcome.refusal, now), anchor, notAdded(file.name));
          return;
        }
        const still = model.meta.assets.find((asset) => asset.id === id);
        if (still?.type !== 'video/webm') return;
        const label = defaultAssetLabel(file.name);
        const asset: Asset = {
          id: assetIdOf(outcome.vtt),
          type: 'text/vtt',
          bytes: outcome.vtt.length,
          ...(label === undefined ? {} : { label }),
        };
        const set = setFilmSubtitles(model, id, language, asset, subtitlesNames(still, language));
        if ('refused' in set) {
          refuse(refusalText(file.name, set.refused, now, 'subtitles'), anchor, notAdded(file.name));
          return;
        }
        model.assetFiles.put({ type: 'text/vtt', bytes: outcome.vtt });
        if (!deps.sources.has(asset.id))
          deps.sources.set(asset.id, { name: file.name, bytes: file.size, scaledFrom: null });
        commitDocumentEdit(model, deps.history, set.edit);
        deps.toast(
          countText(now.words.films.toasts.subtitles, outcome.cues, now.localeTag, {
            ...subtitlesNames(still, language),
            file: file.name,
          }),
        );
        deps.changed();
      });
    },
    dispose() {
      stopFollowing();
    },
  };
}

/** The languages a film's row offers subtitles in: the map's languages, then any other the film has
 *  subtitles in, in the registry's order. */
export function subtitleLanguages(film: Asset, mapLanguages: readonly Language[]): Language[] {
  const held = film.type === 'video/webm' ? film.subtitles : undefined;
  return LANGUAGES.filter((language) => mapLanguages.includes(language) || held?.[language] !== undefined);
}
