import type { Language } from '@open-northland/data';
import { type Asset, MAX_RECORDING_SECONDS } from '@open-northland/data/map-format';
import type { AssetRefusal, AssetUse } from '@open-northland/editor/assets';
import { MAX_RECORDING_SAMPLE_RATE } from '@open-northland/map-import/recording';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { shownMapText } from '../../../shell/map-text.js';
import type { ConvertedUpload, UploadRefusal } from '../../../uploads/protocol.js';

type FilesWords = EditorMessages['texts']['files'];

const KIB = 1024;
const MIB = KIB * KIB;
const SECONDS_PER_MINUTE = 60;
const HZ_PER_KHZ = 1000;
const PIXELS_PER_MEGAPIXEL = 1_000_000;
/** How many leading digits of its id an unnamed file shows. */
const SHOWN_ID_DIGITS = 8;

/** The words a file's sizes, names and messages read in. */
export interface FileWordsContext {
  readonly words: FilesWords;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
}

const decimal = (value: number, tag: string, digits: number) =>
  new Intl.NumberFormat(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
/** At most one decimal, none for a whole number: 44,1 and 96. */
const shortDecimal = (value: number, tag: string) =>
  new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }).format(value);

/** Bytes in MiB with one decimal, as the budget counts them (UI.md „Pliki: 3,7 z 24,0 MiB”). */
export function mib(bytes: number, tag: string): string {
  return decimal(bytes / MIB, tag, 1);
}

/** One file's size: whole KiB under a MiB, else MiB with one decimal. */
export function fileSize(bytes: number, { words, localeTag }: FileWordsContext): string {
  if (bytes < MIB)
    return formatMessage(words.size.kib, {
      size: decimal(Math.max(1, Math.ceil(bytes / KIB)), localeTag, 0),
    });
  return formatMessage(words.size.mib, { size: mib(bytes, localeTag) });
}

/** The most minutes a recording holds, cut to one decimal (UI.md „około 6,5 minuty”). */
export function recordingMinutes(tag: string): string {
  return decimal(Math.floor((MAX_RECORDING_SECONDS / SECONDS_PER_MINUTE) * 10) / 10, tag, 1);
}

/** The name a file shows: the one it was uploaded under this session, else its kind and the start of
 *  its id, since the map stores no file names. */
export function fileName(asset: Asset, uploaded: string | undefined, { words }: FileWordsContext): string {
  if (uploaded !== undefined) return uploaded;
  const id = asset.id.slice(0, SHOWN_ID_DIGITS);
  return formatMessage(asset.type === 'image/png' ? words.unnamed.picture : words.unnamed.recording, { id });
}

/** Where a file is used, as „Gdzie używany” names it; a page's own label is shown safely. */
export function useText(use: AssetUse, { words, names }: FileWordsContext): string {
  if (use.kind === 'mapPicture') return words.uses.mapPicture;
  const label = shownMapText(use.label);
  if (use.language === null) return formatMessage(words.uses.page, { label });
  return formatMessage(words.uses.pageVoice, { label, language: names[use.language] });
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
  const size = fileSize(upload.png.length, context);
  const { source, width, height } = upload;
  if (width === source.width && height === source.height)
    return formatMessage(toasts.picture, { name, size });
  return formatMessage(toasts.pictureScaled, { name, width, height, size });
}

/** Why the upload `name` gave the map no file. */
export function refusalText(
  name: string,
  refusal: UploadRefusal | AssetRefusal,
  context: FileWordsContext,
): string {
  const { refusals } = context.words;
  const tag = context.localeTag;
  const mibOf = (bytes: number) => formatMessage(context.words.size.mib, { size: mib(bytes, tag) });
  switch (refusal.kind) {
    case 'unreadable':
      return formatMessage(refusal.picture ? refusals.unreadablePicture : refusals.unreadableRecording, {
        name,
      });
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
        max: decimal(refusal.max / PIXELS_PER_MEGAPIXEL, tag, 0),
      });
    case 'recording':
      return recordingRefusalText(name, refusal.refusal, context);
    case 'failed':
      return formatMessage(refusals.failed, { name });
    case 'fileTooLarge':
      return formatMessage(
        refusal.type === 'audio/ogg' ? refusals.recordingTooLarge : refusals.pictureTooLarge,
        {
          name,
          size: fileSize(refusal.bytes, context),
          max: fileSize(refusal.max, context),
          minutes: recordingMinutes(tag),
        },
      );
    case 'budget':
      return formatMessage(refusals.budget, {
        used: mibOf(refusal.used),
        size: mibOf(refusal.bytes),
        max: mibOf(refusal.max),
      });
    case 'full':
      return formatMessage(refusals.full, { max: refusal.max });
    case 'otherType':
      return refusal.expected === 'image/png' ? refusals.notPicture : refusals.notRecording;
  }
}

function recordingRefusalText(
  name: string,
  refusal: Extract<UploadRefusal, { kind: 'recording' }>['refusal'],
  context: FileWordsContext,
): string {
  const { refusals } = context.words;
  const tag = context.localeTag;
  switch (refusal.kind) {
    case 'silent':
      return formatMessage(refusals.silent, { name });
    case 'channels':
      return formatMessage(refusals.channels, { name, count: refusal.channels });
    case 'rate':
      return formatMessage(refusals.rate, {
        name,
        rate: shortDecimal(refusal.sampleRate / HZ_PER_KHZ, tag),
        max: shortDecimal(MAX_RECORDING_SAMPLE_RATE / HZ_PER_KHZ, tag),
      });
    case 'long': {
      const whole = Math.ceil(refusal.seconds);
      const length = formatMessage(context.words.duration, {
        minutes: Math.floor(whole / SECONDS_PER_MINUTE),
        seconds: whole % SECONDS_PER_MINUTE,
      });
      return formatMessage(refusals.long, { name, length, minutes: recordingMinutes(tag) });
    }
  }
}
