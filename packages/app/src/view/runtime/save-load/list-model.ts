import { autosaveNumber } from '@open-northland/client-shell/runtime/save-load/autosave-slots';
import { QUICKSAVE_SLOT } from '@open-northland/client-shell/runtime/save-load/quicksave-slot';
import { TICKS_PER_SECOND } from '@open-northland/sim';

/** Pure formatting and naming rules shared by the in-game save panels and the menu's load screen. */

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Game-clock playtime of a tick count: `m:ss` under an hour, `h:mm:ss` from there. */
export function formatPlaytime(tick: number): string {
  const totalSeconds = Math.floor(tick / TICKS_PER_SECOND);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const mmss = `${String(minutes)}:${String(seconds).padStart(2, '0')}`;
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : mmss;
}

/** The same playtime in hours and minutes with the units of the reader's language, for a label. */
export function formatPlayedFor(tick: number, localeTag: string): string {
  const totalMinutes = Math.floor(tick / TICKS_PER_SECOND / SECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const written = (value: number, unit: 'hour' | 'minute'): string =>
    new Intl.NumberFormat(localeTag, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value);
  const minutes = written(totalMinutes % MINUTES_PER_HOUR, 'minute');
  return hours > 0 ? `${written(hours, 'hour')} ${minutes}` : minutes;
}

export function formatSavedAt(savedAt: number | null, localeTag: string): string {
  if (savedAt === null) return '-';
  return new Intl.DateTimeFormat(localeTag, { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(savedAt),
  );
}

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = SECONDS_PER_MINUTE * MS_PER_SECOND;
const HOURS_PER_DAY = 24;

/** How long ago a save was written, for the newest saves; older ones read as their date. */
export function formatSavedAgo(savedAt: number | null, now: number, localeTag: string): string {
  if (savedAt === null) return '-';
  const minutes = Math.floor(Math.max(0, now - savedAt) / MS_PER_MINUTE);
  const ago = new Intl.RelativeTimeFormat(localeTag, { numeric: 'auto', style: 'long' });
  if (minutes < 1) return ago.format(0, 'second');
  if (minutes < MINUTES_PER_HOUR) return ago.format(-minutes, 'minute');
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_PER_DAY) return ago.format(-hours, 'hour');
  return formatSavedAt(savedAt, localeTag);
}

/** {@link formatSavedAgo} for the last day, the day and the month for an older save. */
export function formatSavedDay(savedAt: number, now: number, localeTag: string): string {
  if (now - savedAt < HOURS_PER_DAY * MINUTES_PER_HOUR * MS_PER_MINUTE)
    return formatSavedAgo(savedAt, now, localeTag);
  return new Intl.DateTimeFormat(localeTag, { day: 'numeric', month: 'long' }).format(savedAt);
}

/** A sanitized title doubles as the exported download's file name, so it has to be valid on every OS. */
const INVALID_SAVE_NAME_CHARS = /[\\/:*?"<>|]/g;
const CONTROL_CHAR_CEILING = 0x20;
export const MAX_SAVE_NAME_LENGTH = 120;

/** A typed title as a cross-platform save name; null when nothing usable is left. */
export function sanitizedSaveName(raw: string): string | null {
  const printable = [...raw].filter((ch) => (ch.codePointAt(0) ?? 0) >= CONTROL_CHAR_CEILING).join('');
  const name = printable.replace(INVALID_SAVE_NAME_CHARS, '-').trim().slice(0, MAX_SAVE_NAME_LENGTH);
  return name.length === 0 ? null : name;
}

/** The first free autoname: `template`'s `{n}` starts past the list size and skips taken names. A
 *  template that lost its `{n}` in translation numbers by suffix instead of never terminating. */
export function autoSaveName(template: string, taken: readonly string[]): string {
  const names = new Set(taken);
  const numbered = template.includes('{n}') ? template : `${template} {n}`;
  for (let n = taken.length + 1; ; n++) {
    const candidate = numbered.replace('{n}', String(n));
    if (!names.has(candidate)) return candidate;
  }
}

/** Suffixes a save file may carry; `.json.gz` is what the game writes. */
const SAVE_FILE_SUFFIXES = ['.json.gz', '.json', '.gz'] as const;

/** The list's display name: a file basename without its save suffix. */
export function displayNameOf(file: string): string {
  const auto = autosaveNumber(file);
  if (auto !== null) return `Autosave ${auto}`;
  if (file === QUICKSAVE_SLOT) return 'Quicksave';
  for (const suffix of SAVE_FILE_SUFFIXES) {
    if (file.length > suffix.length && file.endsWith(suffix)) return file.slice(0, -suffix.length);
  }
  return file;
}
