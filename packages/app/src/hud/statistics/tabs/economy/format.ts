import { formatDuration, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { type GoodLasts, LASTS_LEAST_SAMPLES } from './rows.js';

/** Rates keep one decimal, so a trickle reads "0,1" and nothing at all a bare "0". */
const RATE_DIGITS = 1;
/** A falling stock that lasts under this many minutes reads "< 1 min" instead of rounding to zero. */
const LEAST_SHOWN_MINUTES = 1;
export const NO_FIGURE = '\u2013';

export function formatRate(perMinute: number): string {
  return perMinute === 0 ? formatNumber(0) : formatNumber(perMinute, RATE_DIGITS, RATE_DIGITS);
}

/** A balance with its sign: "+0,4", "\u22120,3", a bare "0" for none. */
export function formatBalance(perMinute: number): string {
  return perMinute === 0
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
