const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const TWO_DIGITS = 2;
/** `mm:ss`, or `h:mm:ss` from the first hour on, or plain seconds (UI.md: a time accepts plain
 *  seconds). */
const MINUTES_CLOCK = /^(\d+):([0-5]\d)$/;
const HOURS_CLOCK = /^(\d+):([0-5]\d):([0-5]\d)$/;
const SECONDS = /^\d+$/;

const twoDigits = (value: number): string => String(value).padStart(TWO_DIGITS, '0');

/** Seconds of the match as `mm:ss` within the first hour, `h:mm:ss` past it: `59:00`, `1:30:00`. */
export function clockText(seconds: number): string {
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const rest = twoDigits(seconds % SECONDS_PER_MINUTE);
  return hours === 0 ? `${minutes}:${rest}` : `${hours}:${twoDigits(minutes)}:${rest}`;
}

/** The seconds a typed `h:mm:ss`, `mm:ss` or plain number of seconds holds; null for anything else. */
export function readClock(typed: string): number | null {
  const text = typed.trim();
  if (SECONDS.test(text)) return Number(text);
  const hours = HOURS_CLOCK.exec(text);
  if (hours !== null)
    return Number(hours[1]) * SECONDS_PER_HOUR + Number(hours[2]) * SECONDS_PER_MINUTE + Number(hours[3]);
  const minutes = MINUTES_CLOCK.exec(text);
  if (minutes === null) return null;
  return Number(minutes[1]) * SECONDS_PER_MINUTE + Number(minutes[2]);
}
