import type { AssetId, Language, SubMapId } from '@open-northland/data';
import {
  type AssetEditResult,
  type AssetPlace,
  type AssetUse,
  addAsset,
  assetAt,
  assetUses,
  defaultAssetLabel,
  placeKind,
  replaceAsset,
} from '@open-northland/editor/assets';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import {
  type Asset,
  type AssetKind,
  assetIdOf,
  type MapAssetFile,
  type PageId,
  type RecordingProfile,
} from '@open-northland/map-format';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import type { UploadConverter, UploadOutcome } from '../../../uploads/convert.js';
import type { FilmJobs, PageAim } from '../../../uploads/film/jobs.js';
import type { ConvertedUpload } from '../../../uploads/protocol.js';
import {
  createFilmUploads,
  type FilmUploads,
  type FilmUploadsDeps,
  isFilmFile,
  isSubtitlesFile,
} from './film-uploads.js';
import { convertedText, type FileWordsContext, refusalText } from './words.js';

/** An upload that still converts: a row of „Pliki” for a recording, the row it replaces, or the slot. */
export interface PendingUpload {
  readonly key: number;
  readonly name: string;
  /** The map's file it replaces, or null for a new one. */
  readonly replacing: AssetId | null;
  readonly place: AssetPlace;
  /** Whether it shows as a row of its own: a new recording uploaded on „Pliki”. */
  readonly row: boolean;
}

const LIST: RefusalAnchor = { kind: 'list' };

/** A place a file slot uploads into, and of those a page's and a question's. */
export type SlotPlace = Exclude<AssetPlace, { readonly kind: 'list' }>;
export type PageSlotPlace = Extract<AssetPlace, { readonly kind: 'page' }>;
export type QuestionSlotPlace = Extract<AssetPlace, { readonly kind: 'question' }>;

/** A file a page shows or plays: the page, the file and the language of its recording, null for a
 *  picture. */
export interface PageFileUse {
  readonly subMap: SubMapId | null;
  readonly page: PageId;
  readonly asset: AssetId;
  readonly language: Language | null;
}

/** Where a refusal shows: in the list under „Dodaj plik”, beside the slot of its place, or under the
 *  row of the file a replacement was for. */
export type RefusalAnchor =
  | { readonly kind: 'list' }
  | { readonly kind: 'slot'; readonly place: SlotPlace }
  | { readonly kind: 'row'; readonly asset: AssetId };

/** The profile a recording uploaded into `place` is encoded in: music for a map's music, a voice for a
 *  page; none for the list, where its source picks. */
function placeProfile(place: AssetPlace): RecordingProfile | undefined {
  if (place.kind === 'music') return 'music';
  return place.kind === 'page' ? 'voice' : undefined;
}

/** The profile a file's replacement is encoded in: music where the map or a rule plays it as music, a
 *  voice where a page speaks it, otherwise as its source picks. */
function replacedProfile(uses: readonly AssetUse[] | undefined): RecordingProfile | undefined {
  if (uses?.some((use) => use.kind === 'music' || (use.kind === 'rule' && use.music)) === true)
    return 'music';
  return uses?.some((use) => use.kind === 'page') === true ? 'voice' : undefined;
}

/** Whether two places are one: the same kind, for a map's music the same map, for a question the same
 *  question of the same map, and for a page the same block of the same page, both adding one or neither,
 *  and the same language or film. */
export function samePlace(a: AssetPlace, b: AssetPlace): boolean {
  if (a.kind === 'music' || b.kind === 'music')
    return a.kind === 'music' && b.kind === 'music' && a.subMap === b.subMap;
  if (a.kind === 'question' || b.kind === 'question')
    return (
      a.kind === 'question' && b.kind === 'question' && a.subMap === b.subMap && a.question === b.question
    );
  if (a.kind !== 'page' || b.kind !== 'page') return a.kind === b.kind;
  return (
    a.subMap === b.subMap &&
    a.page === b.page &&
    a.at === b.at &&
    a.adds === b.adds &&
    a.language === b.language &&
    a.film === b.film
  );
}

export interface RefusalNote {
  readonly key: number;
  readonly text: string;
  readonly anchor: RefusalAnchor;
}

/** What a file was before it entered the map, known for the files uploaded this session. */
export interface FileSource {
  readonly name: string;
  readonly bytes: number;
  /** A picture's sides before it was scaled down; null when it was not. */
  readonly scaledFrom: { readonly width: number; readonly height: number } | null;
}

/**
 * The map's files as the session knows them beyond the map: the uploads that convert,
 * what each file was before it entered the map, which the format does not store, and the refusals.
 * „Pliki” shows those of its last batch until they are dismissed or its next upload; each slot shows
 * those of its own last upload until they are dismissed, its next upload or an undo or redo.
 */
export interface FileSession {
  readonly pending: readonly PendingUpload[];
  readonly refusals: readonly RefusalNote[];
  source(id: AssetId): FileSource | undefined;
  /** Converts each file, then enters them in the order they were picked, one step each; with a slot's
   *  `place`, the file entering the map and its place in one step. A batch ends with one toast, and
   *  so does a single file the map did not take. */
  upload(files: readonly File[], place: AssetPlace): void;
  /** Converts `file` and puts it in place of the map's file `id` wherever that is used. */
  replace(id: AssetId, file: File): void;
  /** Dismisses the refusals of slot `place`, or of „Pliki” for null. */
  dismiss(place: SlotPlace | null): void;
  /** Dismisses every slot's refusals, as an undo or redo does. */
  dismissSlots(): void;
  /** The films that convert, wait for a poster, and take subtitles. */
  readonly films: FilmUploads;
  dispose(): void;
}

export interface FileSessionDeps {
  readonly model: MapModel;
  readonly history: History;
  readonly converter: UploadConverter;
  readonly films: FilmJobs;
  /** The seconds each film lasts, where a conversion or the film's bytes told it. */
  readonly lengths: Map<AssetId, number | null>;
  readonly words: () => FileWordsContext;
  readonly shell: EditorMessages['shell'];
  /** How a file of the map is named where the author reads it. */
  readonly nameOf: (asset: Asset) => string;
  readonly toast: FilmUploadsDeps['toast'];
  /** The pending uploads or the refusals changed. */
  readonly changed: () => void;
  /** A film that converts moved on. */
  readonly progressed: () => void;
  /** A batch left refusals anchored at `anchor`. */
  readonly refused: (anchor: RefusalAnchor) => void;
  /** A file entered the list or took another's place: the keyboard goes to its row. */
  readonly landed: (id: AssetId, how: 'added' | 'replaced') => void;
  /** File `id` left the place it held, or the map, for a file that took its place. */
  readonly left: (id: AssetId) => void;
}

/** What a file that entered says: `stored` names what it was converted and stored as, absent for
 *  a file the map held already. */
type Entered = { readonly text: string; readonly stored?: string } | { readonly refusal: string };

export function createFileSession(deps: FileSessionDeps): FileSession {
  const { model } = deps;
  const sources = new Map<AssetId, FileSource>();
  let pending: PendingUpload[] = [];
  let refusals: RefusalNote[] = [];
  let nextKey = 0;

  const { nameOf } = deps;
  const start = (file: File, place: AssetPlace, replacing: AssetId | null): PendingUpload => {
    const recording = !file.type.startsWith('image/');
    const entry = {
      key: nextKey++,
      name: file.name,
      replacing,
      place,
      row: recording && replacing === null && place.kind === 'list',
    };
    pending = [...pending, entry];
    return entry;
  };
  const settle = (entry: PendingUpload): void => {
    pending = pending.filter((each) => each !== entry);
  };
  const refuse = (text: string, anchor: RefusalAnchor): void => {
    refusals = [...refusals, { key: nextKey++, text, anchor }];
  };
  /** Whether `anchor` stands beside slot `place`, or for null on „Pliki”. */
  const shownAt = (anchor: RefusalAnchor, place: SlotPlace | null): boolean =>
    anchor.kind === 'slot' ? place !== null && samePlace(anchor.place, place) : place === null;
  const forget = (place: SlotPlace | null): void => {
    refusals = refusals.filter((note) => !shownAt(note.anchor, place));
  };

  const films = createFilmUploads({
    model,
    history: deps.history,
    jobs: deps.films,
    pictures: deps.converter,
    words: deps.words,
    shell: deps.shell,
    nameOf,
    sources,
    lengths: deps.lengths,
    toast: deps.toast,
    refuse,
    changed: deps.changed,
    progressed: deps.progressed,
    refused: deps.refused,
    landed: deps.landed,
    asRecording: (file, place) => startUploads([file], place),
    aimedPlace: (place, aim) => aimedPlace(place, aim),
    pageWent: (place) => place.kind === 'page' && pageOf(place) === undefined,
  });

  /** Puts a converted file in the map through `enter`, which makes the edit from the entry; its bytes
   *  join the session's files only once the map took it. A refusal speaks for a slot taking files of
   *  type `slot`, or for „Pliki” for null. */
  const take = (
    file: File,
    outcome: UploadOutcome,
    slot: AssetKind | null,
    enter: (asset: Asset) => AssetEditResult,
  ): Entered & { readonly asset?: Asset } => {
    const context = deps.words();
    if (outcome.kind === 'refused')
      return { refusal: refusalText(file.name, outcome.refusal, context, slot) };
    const { upload } = outcome;
    const stored = storedFile(upload);
    const id = assetIdOf(stored.bytes);
    const label = defaultAssetLabel(file.name);
    const asset: Asset =
      upload.kind === 'picture'
        ? {
            id,
            type: upload.type,
            bytes: upload.bytes.length,
            width: upload.width,
            height: upload.height,
            ...(label === undefined ? {} : { label }),
          }
        : { id, type: 'audio/ogg', bytes: upload.ogg.length, ...(label === undefined ? {} : { label }) };
    const known = model.meta.assets.find((each) => each.id === id);
    const result = enter(asset);
    if ('refused' in result) return { refusal: refusalText(file.name, result.refused, context, slot) };
    model.assetFiles.put(stored);
    if (!sources.has(id)) sources.set(id, sourceOf(file, upload));
    commitDocumentEdit(model, deps.history, result.edit);
    if (known !== undefined)
      return { text: formatMessage(context.words.toasts.known, { name: nameOf(known) }), asset: known };
    const converted = convertedText(file.name, upload, file.size, context);
    return { text: converted, stored: converted, asset };
  };

  /** The page of `place`, undefined once it or its sub-map went: an upload may outlive both. */
  const pageOf = (place: PageSlotPlace) =>
    (place.subMap === null ? model.main : model.subMaps.get(place.subMap))?.briefing.pages.find(
      (each) => each.id === place.page,
    );
  /** `place` where the block it aimed at stands now: itself while the page's blocks stayed, the one
   *  block that still holds the file it held, or null for a new block's place or a block that went. */
  const reaimed = (place: PageSlotPlace, aim: PageAim): PageSlotPlace | null => {
    const page = pageOf(place);
    // A page that went answers for itself where the file enters.
    if (page === aim.page || page === undefined) return place;
    if (place.adds || aim.held === null) return null;
    const length = 'layout' in page ? page.layout.length : (page.converted[place.lead]?.length ?? 0);
    const holders = Array.from({ length }, (_, at) => at).filter(
      (at) => assetAt(model, { ...place, at }) === aim.held,
    );
    const [only, ...others] = holders;
    return only === undefined || others.length > 0 ? null : { ...place, at: only };
  };

  /** The block an upload into `place` aims at, for a page's place. */
  const aimOf = (place: AssetPlace): PageAim | null =>
    place.kind === 'page' ? { page: pageOf(place), held: assetAt(model, place) } : null;
  /** Where an upload into `place` that aimed at `aim` enters now, or null when its block went. */
  const aimedPlace = (place: AssetPlace, aim: PageAim | null): AssetPlace | null =>
    place.kind === 'page' && aim !== null ? reaimed(place, aim) : place;

  /** Converts `files` and enters them into `place`. */
  function startUploads(files: readonly File[], place: AssetPlace): void {
    const jobs = files.map((file) => ({
      file,
      entry: start(file, place, null),
      outcome: deps.converter.convert(file, placeProfile(place)),
    }));
    // A page's slot is the block that held this file's place when the upload began, wherever the
    // page's other blocks move it meanwhile.
    const aim = aimOf(place);
    deps.changed();
    void (async () => {
      const anchor: RefusalAnchor = place.kind === 'list' ? { kind: 'list' } : { kind: 'slot', place };
      let added = 0;
      let last = '';
      let landed: AssetId | null = null;
      try {
        // Each file enters in the order it was picked, whichever converted first.
        for (const { file, entry, outcome } of jobs) {
          const converted = await outcome;
          const aimed = aimedPlace(place, aim);
          // The block went while the file converted: the file waits among the map's files.
          const target: AssetPlace = aimed ?? { kind: 'list' };
          const before = assetAt(model, target);
          const entered = take(file, converted, placeKind(target), (asset) =>
            addAsset(model, asset, target, file.name),
          );
          settle(entry);
          if ('refusal' in entered) refuse(entered.refusal, anchor);
          else {
            added++;
            last =
              aimed === null
                ? formatMessage(deps.words().words.toasts.blockGone, { name: file.name })
                : landedText(entered.text, target, before, entered.asset);
            landed = entered.asset?.id ?? landed;
            if (before !== null && assetAt(model, target) !== before) deps.left(before);
          }
          deps.changed();
        }
      } finally {
        for (const { entry } of jobs) settle(entry);
        deps.changed();
      }
      const { toasts } = deps.words().words;
      const [only] = jobs;
      if (jobs.length > 1) deps.toast(formatMessage(toasts.batch, { added, count: jobs.length }));
      else if (added === 1) deps.toast(last);
      else if (only !== undefined) deps.toast(formatMessage(toasts.refused, { name: only.file.name }));
      if (refusals.length > 0) deps.refused(anchor);
      else if (place.kind === 'list' && landed !== null) deps.landed(landed, 'added');
    })();
  }

  /** Converts `file` and puts it in place of file `id`. */
  function startReplace(id: AssetId, file: File): void {
    forget(null);
    const old = model.meta.assets.find((each) => each.id === id);
    if (old === undefined) return;
    const oldName = nameOf(old);
    const entry = start(file, { kind: 'list' }, id);
    deps.changed();
    void (async () => {
      let refusedAt: RefusalAnchor | null = null;
      let landed: AssetId | null = null;
      try {
        const outcome = await deps.converter.convert(file, replacedProfile(assetUses(model).get(id)));
        // The file may have gone while its replacement converted: the new one then enters as a file
        // of its own.
        const still = model.meta.assets.some((each) => each.id === id);
        const entered = take(file, outcome, null, (asset) =>
          still
            ? replaceAsset(model, id, asset, oldName)
            : addAsset(model, asset, { kind: 'list' }, file.name),
        );
        settle(entry);
        if ('refusal' in entered) {
          refusedAt = still ? { kind: 'row', asset: id } : { kind: 'list' };
          refuse(entered.refusal, refusedAt);
          const { toasts } = deps.words().words;
          deps.toast(
            still
              ? formatMessage(toasts.notReplaced, { name: oldName })
              : formatMessage(toasts.refused, { name: file.name }),
          );
        } else {
          const replaced = formatMessage(deps.words().words.toasts.replaced, {
            old: oldName,
            // A file the map held already is known by the name it first came under.
            name: sources.get(entered.asset?.id ?? '')?.name ?? file.name,
          });
          // A new file also says what it was stored as.
          const said = [replaced, ...(entered.stored === undefined ? [] : [entered.stored])];
          deps.toast(still ? joinSentences(deps.shell, said) : entered.text);
          if (still) deps.left(id);
          landed = entered.asset?.id ?? null;
        }
      } finally {
        settle(entry);
        deps.changed();
      }
      // After the list is drawn, so the keyboard lands on what it shows now.
      if (refusedAt !== null) deps.refused(refusedAt);
      else if (landed !== null) deps.landed(landed, 'replaced');
    })();
  }

  return {
    get pending() {
      return pending;
    },
    get refusals() {
      return refusals;
    },
    source: (id) => sources.get(id),
    upload(files, place) {
      const kind = placeKind(place);
      // A film converts on its own; „Pliki” and a film's place take one.
      const asFilm = (file: File) => kind === 'film' || (kind === null && isFilmFile(file));
      const subtitles = kind === null ? files.filter(isSubtitlesFile) : [];
      const others = files.filter((file) => !asFilm(file) && !subtitles.includes(file));
      forget(place.kind === 'list' ? null : place);
      if (others.length > 0) startUploads(others, place);
      for (const file of files)
        if (asFilm(file)) films.start(file, { kind: 'add', place, aim: aimOf(place) });
      if (subtitles.length === 0) return;
      const { refusals } = deps.words().words.films;
      for (const file of subtitles) refuse(formatMessage(refusals.subtitlesHere, { name: file.name }), LIST);
      deps.changed();
      deps.refused(LIST);
    },
    replace(id, file) {
      const old = model.meta.assets.find((each) => each.id === id);
      if (old?.type === 'video/webm') {
        forget(null);
        films.start(file, { kind: 'replace', film: id });
      } else startReplace(id, file);
    },
    films,
    dispose: () => films.dispose(),
    dismiss(place) {
      forget(place);
      deps.changed();
    },
    dismissSlots() {
      refusals = refusals.filter((note) => note.anchor.kind !== 'slot');
      deps.changed();
    },
  };

  /** `text`, and for a slot's place a sentence when its page, question or map went while the file
   *  converted, so the file stands in the list alone, or when the file put there left the one it held
   *  unused. */
  function landedText(text: string, place: AssetPlace, before: AssetId | null, asset?: Asset): string {
    if (place.kind === 'list') return text;
    const { toasts } = deps.words().words;
    // A file that added its block holds the place that block took.
    const now = assetAt(model, place.kind === 'page' ? { ...place, adds: false } : place);
    if (asset !== undefined && now !== asset.id) {
      const gone =
        place.kind === 'music'
          ? toasts.subMapGone
          : place.kind === 'question'
            ? toasts.questionGone
            : toasts.pageGone;
      return joinSentences(deps.shell, [text, gone]);
    }
    if (before === null || now === before || assetUses(model).has(before)) return text;
    const previous = model.meta.assets.find((each) => each.id === before);
    if (previous === undefined) return text;
    const sentence = place.kind === 'mapPicture' ? toasts.previousUnused : toasts.previousPageUnused;
    return joinSentences(deps.shell, [text, formatMessage(sentence, { name: nameOf(previous) })]);
  }
}

function storedFile(upload: ConvertedUpload): MapAssetFile {
  return upload.kind === 'picture'
    ? { type: upload.type, bytes: upload.bytes }
    : { type: 'audio/ogg', bytes: upload.ogg };
}

function sourceOf(file: File, upload: ConvertedUpload): FileSource {
  const scaled =
    upload.kind === 'picture' &&
    (upload.width !== upload.source.width || upload.height !== upload.source.height);
  return {
    name: file.name,
    bytes: file.size,
    scaledFrom: scaled && upload.kind === 'picture' ? upload.source : null,
  };
}
