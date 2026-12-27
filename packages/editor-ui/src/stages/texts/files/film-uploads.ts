import { type AssetId, LANGUAGES, type Language } from '@open-northland/data';
import {
  type AssetPlace,
  addAsset,
  assetAt,
  defaultAssetLabel,
  replaceAsset,
  setFilmSubtitles,
} from '@open-northland/editor/assets';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { countText, formatMessage } from '@open-northland/i18n';
import { type Asset, assetIdOf } from '@open-northland/map-format';
import type { ToastAction } from '../../../controls/toast.js';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import type { UploadConverter } from '../../../uploads/convert.js';
import type {
  FilmJob,
  FilmJobs,
  FilmPurpose,
  FinishedFilm,
  PageAim,
  PosterWait,
} from '../../../uploads/film/jobs.js';
import type { ConvertedFilm, FilmPoster } from '../../../uploads/film/protocol.js';
import { convertSubtitles, MAX_SUBTITLES_UPLOAD_BYTES } from '../../../uploads/subtitles.js';
import { filmRefusalText, filmText, subtitlesRefusalText } from './film-words.js';
import type { FileSource, RefusalAnchor } from './session.js';
import { type FileWordsContext, refusalText } from './words.js';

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
  readonly shell: EditorMessages['shell'];
  readonly nameOf: (asset: Asset) => string;
  readonly sources: Map<AssetId, FileSource>;
  /** The seconds each film lasts, which a conversion tells. */
  readonly lengths: Map<AssetId, number | null>;
  readonly toast: (text: string, action?: ToastAction) => void;
  readonly refuse: (text: string, anchor: RefusalAnchor) => void;
  /** A film or poster wait came or went, or a film moved on. */
  readonly changed: () => void;
  readonly progressed: () => void;
  /** Refusals were added at `anchor`. */
  readonly refused: (anchor: RefusalAnchor) => void;
  readonly landed: (id: AssetId, how: 'added' | 'replaced') => void;
  /** Enters `file` as a recording into `place`: it held sound and no picture. */
  readonly asRecording: (file: File, place: AssetPlace) => void;
  /** Where a film bound for `place`, aimed at `aim`, enters now; null when its block went. */
  readonly aimedPlace: (place: AssetPlace, aim: PageAim | null) => AssetPlace | null;
  /** Whether the page of `place` went, and with it the slot a refusal would stand beside. */
  readonly pageWent: (place: AssetPlace) => boolean;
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

const LIST: AssetPlace = { kind: 'list' };

export function createFilmUploads(deps: FilmUploadsDeps): FilmUploads {
  const { model, nameOf } = deps;

  /** Where a refusal about a film bound for `place`, or replacing film `replaced`, shows. */
  const anchorAt = (place: AssetPlace, replaced: AssetId | null): RefusalAnchor => {
    if (replaced !== null) return { kind: 'row', asset: replaced };
    return place.kind === 'list' || deps.pageWent(place) ? { kind: 'list' } : { kind: 'slot', place };
  };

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
    // A page's block that moved while the film converted takes it where it stands now; a block or a
    // film to replace that went leaves the film among the map's files.
    const aimed = purpose.kind === 'add' ? deps.aimedPlace(purpose.place, purpose.aim) : null;
    const place = aimed ?? LIST;
    const known = model.meta.assets.find((asset) => asset.id === filmAsset.id);
    const result =
      replaced === undefined
        ? addAsset(model, filmAsset, place, file.name, [posterAsset])
        : replaceAsset(model, replaced.id, filmAsset, nameOf(replaced), [posterAsset]);
    const anchor = anchorAt(place, replaced?.id ?? null);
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
    const blockGone = purpose.kind === 'add' && aimed === null;
    // A film that added its block holds the place that block took.
    const pageGone = place.kind === 'page' && assetAt(model, { ...place, adds: false }) !== filmAsset.id;
    const entered =
      known === undefined
        ? filmText(file.name, film, context)
        : formatMessage(context.words.toasts.known, { name: nameOf(known) });
    deps.toast(
      blockGone
        ? formatMessage(context.words.toasts.blockGone, { name: file.name })
        : pageGone
          ? joinSentences(deps.shell, [entered, context.words.toasts.pageGone])
          : entered,
    );
    deps.changed();
    if (replaced !== undefined) deps.landed(filmAsset.id, 'replaced');
    else if (place.kind === 'list' || pageGone) deps.landed(filmAsset.id, 'added');
  }

  function take({ job, file, outcome }: FinishedFilm): void {
    const { purpose } = job;
    if (outcome.kind === 'converted') {
      enter(file, purpose, outcome.film, outcome.poster);
      return;
    }
    const { refusal } = outcome;
    // Sound without a picture dropped on „Pliki” is a recording.
    if (refusal.kind === 'noPicture' && purpose.kind === 'add' && purpose.place.kind === 'list') {
      deps.asRecording(file, purpose.place);
      return;
    }
    const text = filmRefusalText(file.name, refusal, deps.words());
    if (text !== null) refuse(text, refusalAnchor(purpose), notAdded(file.name));
  }

  /** Where a refusal about a film of `purpose` shows now. */
  function refusalAnchor(purpose: FilmPurpose): RefusalAnchor {
    if (purpose.kind === 'add') return anchorAt(deps.aimedPlace(purpose.place, purpose.aim) ?? LIST, null);
    // A refusal for a film to replace that went meanwhile shows on „Pliki”.
    const held = model.meta.assets.some((asset) => asset.id === purpose.film);
    return anchorAt(LIST, held ? purpose.film : null);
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
      return deps.jobs.waiting;
    },
    start(file, purpose) {
      deps.jobs.start(file, purpose);
    },
    cancel(key) {
      deps.jobs.cancel(key);
    },
    poster(key, picture) {
      if (!deps.jobs.posterConverting(key)) return;
      // The film enters through the jobs, so the view open when the picture converts enters it.
      void deps.pictures.convert(picture).then((outcome) => {
        if (outcome.kind === 'converted' && outcome.upload.kind === 'picture') {
          deps.jobs.posterDone(key, outcome.upload);
          return;
        }
        const still = deps.jobs.waiting.find((each) => each.key === key);
        deps.jobs.posterDone(key, null);
        if (still === undefined) return;
        const context = deps.words();
        const text =
          outcome.kind === 'refused'
            ? refusalText(picture.name, outcome.refusal, context, 'picture')
            : formatMessage(context.words.refusals.notPicture, { name: picture.name });
        refuse(text, refusalAnchor(still.purpose), notAdded(picture.name));
      });
    },
    drop(key) {
      deps.jobs.release(key);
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
          { label: deps.shell.undo, run: () => deps.history.undo(), undoesStep: true },
        );
        deps.changed();
        return;
      }
      const unread = () =>
        refuse(
          formatMessage(deps.words().words.refusals.failed, { name: file.name }),
          anchor,
          notAdded(file.name),
        );
      // Asked before the read, so a large file that is no subtitles is never read whole.
      if (file.size > MAX_SUBTITLES_UPLOAD_BYTES) {
        const refusal = { kind: 'tooBig', bytes: file.size, max: MAX_SUBTITLES_UPLOAD_BYTES } as const;
        refuse(subtitlesRefusalText(file.name, refusal, context), anchor, notAdded(file.name));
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
      }, unread);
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
