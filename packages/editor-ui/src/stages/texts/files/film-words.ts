import { formatMessage, formatNumber } from '@open-northland/i18n';
import type { FilmJob } from '../../../uploads/film/jobs.js';
import type { ConvertedFilm, FilmRefusal } from '../../../uploads/film/protocol.js';
import type { SubtitlesRefusal } from '../../../uploads/subtitles.js';
import { type FileWordsContext, fileSize } from './words.js';

const SECONDS_PER_MINUTE = 60;
const PERCENT = 100;

/** A length in whole minutes and seconds, rounded to the nearest second. */
export function lengthText(seconds: number, { words }: FileWordsContext): string {
  const whole = Math.round(seconds);
  return formatMessage(words.duration, {
    minutes: Math.floor(whole / SECONDS_PER_MINUTE),
    seconds: whole % SECONDS_PER_MINUTE,
  });
}

/** What a film that converts says of its progress: its step and how far into it, or that it waits. */
export function filmProgressText(job: FilmJob, { words }: FileWordsContext): string {
  const { progress } = job;
  if (progress === null) return words.films.waiting;
  return formatMessage(words.films.progress, {
    step: words.films.steps[progress.step],
    percent: formatNumber(Math.floor(progress.share * PERCENT)),
  });
}

/** What the toast says once a film entered the map. */
export function filmText(name: string, film: ConvertedFilm, context: FileWordsContext): string {
  const { toasts } = context.words.films;
  const size = fileSize(film.bytes.length, context);
  if (film.kept) return formatMessage(toasts.kept, { name, size });
  return formatMessage(toasts.converted, {
    name,
    width: film.width,
    height: film.height,
    length: lengthText(film.seconds, context),
    size,
  });
}

/** Why the upload `name` gave no film, and what to do instead; null for a film the author cancelled,
 *  which says nothing. */
export function filmRefusalText(
  name: string,
  refusal: FilmRefusal,
  context: FileWordsContext,
): string | null {
  const { refusals } = context.words.films;
  switch (refusal.kind) {
    case 'notFilm':
      return formatMessage(refusals.notFilm, { name });
    case 'noPicture':
      return formatMessage(refusals.noPicture, { name });
    case 'undecodable':
      return formatMessage(refusal.track === 'picture' ? refusals.pictureCodec : refusals.soundCodec, {
        name,
        codec: refusal.codec ?? '?',
      });
    case 'truncated':
      return formatMessage(refusals.truncated, { name });
    case 'long':
      return formatMessage(refusals.long, {
        name,
        length: lengthText(refusal.seconds, context),
        max: lengthText(refusal.maxSeconds, context),
      });
    case 'noEncoder':
      return formatMessage(refusals.noEncoder, { name });
    case 'cancelled':
      return null;
    case 'failed':
      return formatMessage(refusals.failed, { name });
  }
}

/** Why the file `name` gave a film no subtitles, and what to do instead. */
export function subtitlesRefusalText(
  name: string,
  refusal: SubtitlesRefusal,
  context: FileWordsContext,
): string {
  const { refusals } = context.words.films;
  switch (refusal.kind) {
    case 'empty':
      return formatMessage(context.words.refusals.empty, { name });
    case 'tooBig':
      return formatMessage(refusals.subtitlesTooBig, {
        name,
        size: fileSize(refusal.bytes, context),
        max: fileSize(refusal.max, context),
      });
    case 'noLines':
      return formatMessage(refusals.subtitlesNoLines, { name });
  }
}
