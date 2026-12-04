import { TICKS_PER_SECOND } from '@open-northland/sim';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** The token a goal text or an info line prints its countdown's time left at: `%d` is the counter's and
 *  the count's, so the time takes a letter of its own. */
export const COUNTDOWN_PLACEHOLDER = '%t';

/** Game seconds as `mm:ss`, or `h:mm:ss` from an hour on; a part second counts as a whole one. */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  const secs = whole % SECONDS_PER_MINUTE;
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  const pad = (value: number): string => String(value).padStart(2, '0');
  if (minutes < MINUTES_PER_HOUR) return `${pad(minutes)}:${pad(secs)}`;
  return `${Math.floor(minutes / MINUTES_PER_HOUR)}:${pad(minutes % MINUTES_PER_HOUR)}:${pad(secs)}`;
}

/** The game seconds left at `tick` of a countdown ending on tick `endsAtTick`, none below zero. */
export function secondsLeft(endsAtTick: number, tick: number): number {
  return Math.max(0, Math.ceil((endsAtTick - tick) / TICKS_PER_SECOND));
}

/** `text` with its first {@link COUNTDOWN_PLACEHOLDER} replaced by `seconds` as {@link formatCountdown}
 *  prints them. */
export function withCountdown(text: string, seconds: number): string {
  const at = text.indexOf(COUNTDOWN_PLACEHOLDER);
  if (at < 0) return text;
  return `${text.slice(0, at)}${formatCountdown(seconds)}${text.slice(at + COUNTDOWN_PLACEHOLDER.length)}`;
}
