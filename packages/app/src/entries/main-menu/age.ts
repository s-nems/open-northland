const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** The units an age is told in, each from the age where the one after it says too much. */
const AGES = [
  { unit: 'month', ms: 30 * MS_PER_DAY, from: 60 * MS_PER_DAY },
  { unit: 'week', ms: 7 * MS_PER_DAY, from: 14 * MS_PER_DAY },
  { unit: 'day', ms: MS_PER_DAY, from: MS_PER_DAY },
  { unit: 'hour', ms: MS_PER_HOUR, from: MS_PER_HOUR },
  { unit: 'minute', ms: MS_PER_MINUTE, from: MS_PER_MINUTE },
] as const;

const formats = new Map<string, Intl.RelativeTimeFormat>();

/** How long ago `at` was, in one unit; null under a minute, which reads as "just now". */
export function formatAgo(
  at: number,
  now: number,
  tag: string,
  style: 'long' | 'short' = 'long',
): string | null {
  const age = now - at;
  const told = AGES.find(({ from }) => age >= from);
  if (told === undefined) return null;
  const key = `${tag}|${style}`;
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.RelativeTimeFormat(tag, { numeric: 'auto', style });
    formats.set(key, format);
  }
  return format.format(-Math.floor(age / told.ms), told.unit);
}
