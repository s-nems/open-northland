const SECONDS_PER_MINUTE = 60;
const SECONDS_DIGITS = 2;
/** `mm:ss` with any count of minutes, or plain seconds (UI.md: a time accepts plain seconds). */
const CLOCK = /^(\d+):([0-5]\d)$/;
const SECONDS = /^\d+$/;

/** Seconds of the match as `mm:ss`, the minutes running past 59: `90:00`. */
export function clockText(seconds: number): string {
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  return `${minutes}:${String(seconds % SECONDS_PER_MINUTE).padStart(SECONDS_DIGITS, '0')}`;
}

/** The seconds a typed `mm:ss` or plain number of seconds holds; null for anything else. */
export function readClock(typed: string): number | null {
  const text = typed.trim();
  if (SECONDS.test(text)) return Number(text);
  const clock = CLOCK.exec(text);
  if (clock === null) return null;
  return Number(clock[1]) * SECONDS_PER_MINUTE + Number(clock[2]);
}
