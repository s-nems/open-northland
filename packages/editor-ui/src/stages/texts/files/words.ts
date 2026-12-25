import type { AssetId, Language, SubMapId } from '@open-northland/data';
import type { AssetRefusal, AssetUse } from '@open-northland/editor/assets';
import { formatMessage, formatNumber } from '@open-northland/i18n';
import {
  type Asset,
  type AssetKind,
  assetKindOf,
  maxRecordingSeconds,
  type PageId,
  type PictureType,
  type RecordingProfile,
} from '@open-northland/map-format';
import { MAX_RECORDING_SAMPLE_RATE } from '@open-northland/map-import/recording';
import type { EditorMessages } from '../../../i18n/index.js';
import { shownMapText } from '../../../shell/map-text.js';
import type { ConvertedUpload, UploadRefusal } from '../../../uploads/protocol.js';

type FilesWords = EditorMessages['texts']['files'];

const KIB = 1024;
const MIB = KIB * KIB;
const SECONDS_PER_MINUTE = 60;
const HZ_PER_KHZ = 1000;
const PIXELS_PER_MEGAPIXEL = 1_000_000;
/** The name a stored picture's format reads under in every language. */
const PICTURE_FORMAT_NAMES: Readonly<Record<PictureType, string>> = {
  'image/png': 'PNG',
  'image/webp': 'WebP',
};
/** The words a file's sizes, names and messages read in. */
export interface FileWordsContext {
  readonly words: FilesWords;
  readonly listJoiner: string;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  /** How a page of scope `subMap` is named where the author reads it, a sub-map's after its title. */
  readonly pageName: (subMap: SubMapId | null, page: PageId) => string;
  /** How a sub-map's music, a rule that plays a recording or a question that shows a picture is named, as
   *  the „Gdzie” column names it. */
  readonly placeName: (use: PlaceUse) => string;
  /** How film `film` of the map is named, whose poster or subtitles a file is. */
  readonly filmName: (film: AssetId) => string;
}

/** A use of a file outside the briefing: a sub-map's music, a rule, or a question. */
export type PlaceUse = Extract<AssetUse, { readonly kind: 'music' | 'rule' | 'question' }>;

/** What names a file when it carries no authored label of its own. */
export interface FileNaming {
  /** The name it was uploaded under this session. */
  readonly uploaded: string | undefined;
  /** The first place that uses it. */
  readonly use: AssetUse | undefined;
  /** Its place, from 1, among the map's files. */
  readonly number: number;
}

const decimal = (value: number, digits: number) => formatNumber(value, digits, digits);
/** At most one decimal, none for a whole number: 44,1 and 96. */
const shortDecimal = (value: number) => formatNumber(value, 1);

/** Bytes in MiB with one decimal. */
export function mib(bytes: number): string {
  return decimal(bytes / MIB, 1);
}

/** Below this the budget shows KiB, which a tenth of a MiB would round to nothing. */
const BUDGET_KIB_BELOW = MIB / 10;

/** The bytes the map's files hold, as the budget line shows them: KiB under a tenth of a MiB. */
export function budgetSize(bytes: number, context: FileWordsContext): string {
  if (bytes > 0 && bytes < BUDGET_KIB_BELOW) return fileSize(bytes, context);
  return formatMessage(context.words.size.mib, { size: mib(bytes) });
}

/** One file's size: whole KiB under a MiB, else MiB with one decimal. */
export function fileSize(bytes: number, { words }: FileWordsContext): string {
  if (bytes < MIB)
    return formatMessage(words.size.kib, {
      size: decimal(Math.max(1, Math.ceil(bytes / KIB)), 0),
    });
  return formatMessage(words.size.mib, { size: mib(bytes) });
}

/** `seconds` in minutes, cut to one decimal. */
function minutesOf(seconds: number): string {
  return decimal(Math.floor((seconds / SECONDS_PER_MINUTE) * 10) / 10, 1);
}

/** The most minutes a recording of `profile` holds, cut to one decimal. */
export function recordingMinutes(profile: RecordingProfile): string {
  return minutesOf(maxRecordingSeconds(profile));
}

/**
 * The automatic name a file takes when it has no authored label: the first place that uses it, with
 * its place among that page's pictures, films or recordings where the page holds several; else the
 * name it was uploaded under this session; else its kind and its number among the map's files.
 */
export function fallbackFileName(
  asset: Asset,
  { uploaded, use, number }: FileNaming,
  context: FileWordsContext,
): string {
  const { named, unnamed } = context.words;
  const kind = assetKindOf(asset.type);
  if (use === undefined) return uploaded ?? formatMessage(unnamed[kind], { number });
  switch (use.kind) {
    case 'mapPicture':
      return named.mapPicture;
    case 'itemIcon':
      return formatMessage(named.itemIcon, { item: use.item });
    case 'itemGround':
      return formatMessage(named.itemGround, { item: use.item });
    case 'peopleIcon':
      return formatMessage(named.peopleIcon, { people: use.people });
    case 'peopleGraphic':
      return formatMessage(named.peopleGraphic, { people: use.people });
    case 'buildingGraphic':
      return formatMessage(named.buildingGraphic, { people: use.people });
    case 'music':
      return use.subMap === null
        ? named.mapMusic
        : formatMessage(named.subMapMusic, { where: context.placeName(use) });
    case 'rule':
      return formatMessage(kind === 'film' ? named.ruleFilm : named.ruleRecording, {
        where: context.placeName(use),
      });
    case 'question':
      return formatMessage(named.questionPicture, { where: context.placeName(use) });
    case 'film': {
      const film = context.filmName(use.film);
      return use.language === null
        ? formatMessage(named.poster, { film })
        : formatMessage(named.subtitles, { film, language: context.names[use.language] });
    }
    case 'page': {
      const several = use.of > 1;
      const place = {
        page: shownMapText(context.pageName(use.subMap, use.page)),
        at: use.at,
        of: use.of,
        language: use.language === null ? '' : context.names[use.language],
      };
      if (kind === 'film') return formatMessage(several ? named.filmOf : named.film, place);
      if (use.language === null) return formatMessage(several ? named.pictureOf : named.picture, place);
      return formatMessage(several ? named.recordingOf : named.recording, place);
    }
  }
}

/**
 * The name a file shows across the editor: its authored label (shown safely) when set, else its
 * automatic {@link fallbackFileName}.
 */
export function fileName(asset: Asset, naming: FileNaming, context: FileWordsContext): string {
  return asset.label !== undefined ? shownMapText(asset.label) : fallbackFileName(asset, naming, context);
}

/** Where a file is used, as „Gdzie używany” names it; a page's name is shown safely. */
export function useText(use: AssetUse, context: FileWordsContext): string {
  const { words, names } = context;
  if (use.kind === 'mapPicture') return words.uses.mapPicture;
  if (use.kind === 'itemIcon') return words.uses.itemIcon;
  if (use.kind === 'itemGround') return words.uses.itemGround;
  if (use.kind === 'peopleIcon') return words.uses.peopleIcon;
  if (use.kind === 'peopleGraphic') return words.uses.peopleGraphic;
  if (use.kind === 'buildingGraphic') return words.uses.buildingGraphic;
  if (use.kind === 'music')
    return use.subMap === null
      ? words.uses.mapMusic
      : formatMessage(words.uses.subMapMusic, { where: context.placeName(use) });
  if (use.kind === 'rule') return context.placeName(use);
  if (use.kind === 'question')
    return formatMessage(words.uses.questionPicture, { where: context.placeName(use) });
  if (use.kind === 'film') {
    const film = context.filmName(use.film);
    return use.language === null
      ? formatMessage(words.uses.poster, { film })
      : formatMessage(words.uses.subtitles, { film, language: names[use.language] });
  }
  const label = shownMapText(context.pageName(use.subMap, use.page));
  if (use.language === null) return formatMessage(words.uses.page, { label });
  return formatMessage(words.uses.pageVoice, { label, language: names[use.language] });
}

/** What a row says of a file uploaded this session beside its size: its size before conversion, or
 *  the sides it was scaled down from; null for a file the session knows nothing of. */
export function sourceText(
  source:
    | {
        readonly bytes: number;
        readonly scaledFrom: { readonly width: number; readonly height: number } | null;
      }
    | undefined,
  asset: Asset,
  context: FileWordsContext,
): string | null {
  if (source === undefined) return null;
  const { words } = context;
  if (asset.type === 'audio/ogg')
    return formatMessage(words.before, { size: fileSize(source.bytes, context) });
  return source.scaledFrom === null ? null : formatMessage(words.scaledFrom, source.scaledFrom);
}

/** What the toast says after a file entered the map. */
export function convertedText(
  name: string,
  upload: ConvertedUpload,
  sourceBytes: number,
  context: FileWordsContext,
): string {
  const { toasts } = context.words;
  if (upload.kind === 'recording') {
    const after = fileSize(upload.ogg.length, context);
    if (upload.ogg.length >= sourceBytes) return formatMessage(toasts.recordingSaved, { name, after });
    return formatMessage(toasts.recording, { name, before: fileSize(sourceBytes, context), after });
  }
  const size = fileSize(upload.bytes.length, context);
  const { source, width, height } = upload;
  const format = PICTURE_FORMAT_NAMES[upload.type];
  if (width === source.width && height === source.height)
    return formatMessage(toasts.picture, { name, format, size });
  return formatMessage(toasts.pictureScaled, { name, width, height, format, size });
}

/** Why the upload `name` gave the map no file; a slot that takes only files of type `slot` names
 *  that type alone. */
export function refusalText(
  name: string,
  refusal: UploadRefusal | AssetRefusal,
  context: FileWordsContext,
  slot: AssetKind | null,
): string {
  const { refusals } = context.words;
  const mibOf = (bytes: number) => formatMessage(context.words.size.mib, { size: mib(bytes) });
  switch (refusal.kind) {
    case 'empty':
      return formatMessage(refusals.empty, { name });
    case 'unreadable': {
      const text = {
        picture: refusals.unreadablePicture,
        recording: refusals.unreadableRecording,
        unknown: refusals.unreadableUnknown,
      };
      if (slot === null || slot === refusal.as) return formatMessage(text[refusal.as], { name });
      return formatMessage(
        slot === 'picture'
          ? refusals.unreadableForPicture
          : slot === 'graphics'
            ? refusals.unreadableForGraphics
            : refusals.unreadableForRecording,
        { name },
      );
    }
    case 'tooBig':
      return formatMessage(refusals.tooBig, {
        name,
        size: fileSize(refusal.bytes, context),
        max: fileSize(refusal.max, context),
      });
    case 'pixels':
      return formatMessage(refusals.pixels, {
        name,
        width: refusal.width,
        height: refusal.height,
        max: decimal(refusal.max / PIXELS_PER_MEGAPIXEL, 0),
      });
    case 'recording':
      return recordingRefusalText(name, refusal.refusal, context);
    case 'failed':
      return formatMessage(refusals.failed, { name });
    case 'fileTooLarge': {
      const kind = assetKindOf(refusal.type);
      const text =
        kind === 'recording'
          ? refusals.recordingTooLarge
          : kind === 'picture'
            ? refusals.pictureTooLarge
            : refusals.fileTooLarge;
      return formatMessage(text, {
        name,
        size: fileSize(refusal.bytes, context),
        max: fileSize(refusal.max, context),
        minutes: recordingMinutes('music'),
      });
    }
    case 'budget':
      return formatMessage(refusals.budget, {
        name,
        used: mibOf(refusal.used),
        size: mibOf(refusal.bytes),
        max: mibOf(refusal.max),
      });
    case 'full':
      return formatMessage(refusals.full, { name, max: refusal.max });
    case 'otherType': {
      const text = {
        picture: refusals.notPicture,
        recording: slot === null ? refusals.notRecording : refusals.notRecordingHere,
        film: refusals.notFilm,
        subtitles: refusals.notSubtitles,
        graphics: refusals.notGraphics,
      }[refusal.expected];
      return formatMessage(text, { name });
    }
    case 'poster':
      return formatMessage(refusals.poster, { name, film: context.filmName(refusal.film) });
  }
}

function recordingRefusalText(
  name: string,
  refusal: Extract<UploadRefusal, { kind: 'recording' }>['refusal'],
  context: FileWordsContext,
): string {
  const { refusals } = context.words;
  switch (refusal.kind) {
    case 'silent':
      return formatMessage(refusals.silent, { name });
    case 'channels':
      return formatMessage(refusals.channels, { name, count: refusal.channels });
    case 'rate':
      return formatMessage(refusals.rate, {
        name,
        rate: shortDecimal(refusal.sampleRate / HZ_PER_KHZ),
        max: shortDecimal(MAX_RECORDING_SAMPLE_RATE / HZ_PER_KHZ),
      });
    case 'long': {
      const whole = Math.ceil(refusal.seconds);
      const length = formatMessage(context.words.duration, {
        minutes: Math.floor(whole / SECONDS_PER_MINUTE),
        seconds: whole % SECONDS_PER_MINUTE,
      });
      return formatMessage(refusals.long, { name, length, minutes: minutesOf(refusal.max) });
    }
  }
}
