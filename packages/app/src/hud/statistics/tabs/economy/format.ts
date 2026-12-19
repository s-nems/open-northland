import { formatDuration, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { type GoodLasts, LASTS_LEAST_SAMPLES } from './rows.js';

/** Rates keep one decimal; a trickle under the least one shown reads "< 0,1", and nothing at all a dash. */
const RATE_DIGITS = 1;
const LEAST_SHOWN_RATE = 10 ** -RATE_DIGITS;
/** A falling stock that lasts under this many minutes reads "< 1 min" instead of rounding to zero. */
const LEAST_SHOWN_MINUTES = 1;
export const NO_FIGURE = '\u2013';

/** Whether a rate shows as zero at one decimal. */
const roundsToZero = (perMinute: number): boolean => Math.abs(perMinute) < LEAST_SHOWN_RATE / 2;

export function formatRate(perMinute: number): string {
  if (perMinute === 0) return NO_FIGURE;
  if (roundsToZero(perMinute)) return `< ${formatNumber(LEAST_SHOWN_RATE, RATE_DIGITS, RATE_DIGITS)}`;
  return formatNumber(perMinute, RATE_DIGITS, RATE_DIGITS);
}

/** A balance with its sign: "+0,4", "\u22120,3", a bare "0" for none or one too small to show. */
export function formatBalance(perMinute: number): string {
  return roundsToZero(perMinute)
    ? formatNumber(0)
    : formatNumber(perMinute, RATE_DIGITS, RATE_DIGITS, true, 'exceptZero');
}

/** The "lasts for" cell: a falling stock's time, the word for an empty one, else a dash. */
export function lastsText(lasts: GoodLasts, stock: number | null): string {
  if (lasts.kind !== 'falls') return NO_FIGURE;
  if (stock === 0) return messages().hud.statisticsEconomy.gone;
  if (lasts.minutes < LEAST_SHOWN_MINUTES) return `< ${formatDuration(LEAST_SHOWN_MINUTES)}`;
  return formatDuration(lasts.minutes);
}

/** Why a "lasts for" cell shows a dash. */
export function lastsDashTip(lasts: GoodLasts): string | null {
  const copy = messages().hud.statisticsEconomy;
  if (lasts.kind === 'steady') return copy.steady;
  if (lasts.kind === 'early') return formatMessage(copy.early, { minutes: LASTS_LEAST_SAMPLES });
  return null;
}
