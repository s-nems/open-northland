import type { RankedMatch } from '@open-northland/data';
import { bcp47Tag, formatNumber, messages } from '@open-northland/i18n';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import { formatAgo, formatPlayed } from '../network/hall/model.js';

/** How the ranking writes times, lengths and points, in the reader's language. */

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MINUTES_PER_HOUR = 60;
const MS_PER_DAY = 24 * MINUTES_PER_HOUR * MS_PER_MINUTE;
const DAYS_PER_WEEK = 7;
const DAYS_PER_MONTH = 30;
/** From here on whole weeks, then whole months, say enough. */
const WEEKS_FROM_DAYS = 14;
const MONTHS_FROM_DAYS = 60;

/** A text of any script between names or numbers of another keeps to itself (first strong isolate). */
export const isolated = (text: string): string => `\u2068${text}\u2069`;

export function formatLastPlayed(iso: string, now = Date.now(), tag = bcp47Tag()): string {
  const at = Date.parse(iso);
  const days = Math.floor((now - at) / MS_PER_DAY);
  if (days < WEEKS_FROM_DAYS) return formatAgo(at, now, tag) ?? messages().network.justNow;
  const format = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
  return days < MONTHS_FROM_DAYS
    ? format.format(-Math.floor(days / DAYS_PER_WEEK), 'week')
    : format.format(-Math.floor(days / DAYS_PER_MONTH), 'month');
}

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

/** How long the players sat at the match, pauses included; null while it runs. */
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

/** The match's own clock, which runs faster than the players'. */
export function formatMatchClock(tick: number): string {
  return formatPlayed((tick / TICKS_PER_SECOND) * MS_PER_SECOND);
}

/** Points as they stand, four digits without a separator. */
export const formatPoints = (points: number): string => formatNumber(points, 0, 0, false);

/** What a match did to a player's points, with its sign. */
export const formatChange = (before: number, after: number): string =>
  formatNumber(after - before, 0, 0, false, 'exceptZero');

export const formatRecord = (won: number, lost: number): string => `${won}-${lost}`;
