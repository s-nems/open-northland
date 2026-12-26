import type { RankedMatch } from '@open-northland/data';
import { bcp47Tag, formatNumber, messages } from '@open-northland/i18n';

/** How the ranking writes times, lengths and points, in the reader's language. */

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MS_PER_HOUR = MINUTES_PER_HOUR * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** The units an age is told in, each from the age where the one before it says too much. */
const AGES = [
  { unit: 'month', ms: 30 * MS_PER_DAY, from: 60 * MS_PER_DAY },
  { unit: 'week', ms: 7 * MS_PER_DAY, from: 14 * MS_PER_DAY },
  { unit: 'day', ms: MS_PER_DAY, from: MS_PER_DAY },
  { unit: 'hour', ms: MS_PER_HOUR, from: MS_PER_HOUR },
  { unit: 'minute', ms: MS_PER_MINUTE, from: MS_PER_MINUTE },
] as const;

/** A text of any script between names or numbers of another keeps to itself (first strong isolate). */
export const isolated = (text: string): string => `\u2068${text}\u2069`;

/** How long ago it was, in one short unit. */
export function formatAge(iso: string, now = Date.now(), tag = bcp47Tag()): string {
  const age = now - Date.parse(iso);
  const told = AGES.find(({ from }) => age >= from);
  if (told === undefined) return messages().network.justNow;
  const format = new Intl.RelativeTimeFormat(tag, { numeric: 'auto', style: 'short' });
  return format.format(-Math.floor(age / told.ms), told.unit);
}

const PERCENT = 100;
/** The share of the points a match counts for. */
export const formatShare = (share: number): string => `${formatNumber(share * PERCENT)}%`;

const YEAR: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const CLOCK: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

export function formatDay(iso: string): string {
  return new Intl.DateTimeFormat(bcp47Tag(), YEAR).format(Date.parse(iso));
}

/** The day and the clock, with the year once it is not this one. */
export function formatMoment(iso: string, now = Date.now()): string {
  const at = Date.parse(iso);
  const thisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  const day: Intl.DateTimeFormatOptions = thisYear ? { day: 'numeric', month: 'short' } : YEAR;
  return new Intl.DateTimeFormat(bcp47Tag(), { ...day, ...CLOCK }).format(at);
}

export function formatDays(from: string, to: string): string {
  return new Intl.DateTimeFormat(bcp47Tag(), YEAR).formatRange(Date.parse(from), Date.parse(to));
}

/** How long the players sat at the match, pauses included, which is not the time in the game; null while it
 *  runs. */
export function formatLength({ startedAt, endedAt }: Pick<RankedMatch, 'startedAt' | 'endedAt'>) {
  if (endedAt === null) return null;
  const minutes = Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / MS_PER_MINUTE);
  const unit = (value: number, name: 'hour' | 'minute'): string =>
    new Intl.NumberFormat(bcp47Tag(), { style: 'unit', unit: name, unitDisplay: 'short' }).format(value);
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const rest = minutes % MINUTES_PER_HOUR;
  if (hours === 0) return unit(rest, 'minute');
  return rest === 0 ? unit(hours, 'hour') : `${unit(hours, 'hour')} ${unit(rest, 'minute')}`;
}

/** Points as they stand, four digits without a separator. */
export const formatPoints = (points: number): string => formatNumber(points, 0, 0, false);

/** Points won or lost, with their sign and without the gap some languages put in it. */
export const formatSigned = (points: number): string => formatNumber(points, 0, 0, false, 'exceptZero');

/** What a match did to a player's points. */
export const formatChange = (before: number, after: number): string => formatSigned(after - before);

export const formatRecord = (won: number, lost: number): string => `${won}-${lost}`;
