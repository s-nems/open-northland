import type { RankedMatch } from '@open-northland/data';
import { bcp47Tag, formatNumber, messages } from '@open-northland/i18n';
import { signedPoints } from '../../../hud/ranked/words.js';
import { formatAgo } from '../age.js';

/** How the ranking writes times, lengths and points, in the reader's language. */

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/** How long ago it was, in one short unit. */
export const formatAge = (iso: string, now = Date.now()): string =>
  formatAgo(Date.parse(iso), now, bcp47Tag(), 'short') ?? messages().network.justNow;

const PERCENT = 100;
/** The share of the points a match counts for. */
export const formatShare = (share: number): string => `${formatNumber(share * PERCENT)}%`;

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
const YEAR: Intl.DateTimeFormatOptions = { ...DATE, year: 'numeric' };
const CLOCK: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

export function formatDay(iso: string): string {
  return new Intl.DateTimeFormat(bcp47Tag(), YEAR).format(Date.parse(iso));
}

/** The day without its year, inside one season. */
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(bcp47Tag(), DATE).format(Date.parse(iso));
}

/** The day and the clock, with the year once it is not this one. */
export function formatMoment(iso: string, now = Date.now()): string {
  const at = Date.parse(iso);
  const thisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(bcp47Tag(), { ...(thisYear ? DATE : YEAR), ...CLOCK }).format(at);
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

/** What a match did to a player's points. */
export const formatChange = (before: number, after: number): string => signedPoints(after - before);

export const formatRecord = (won: number, lost: number): string => `${won}-${lost}`;
