import type { Match } from '../ranked/matches.js';
import { shownRating } from '../ranked/players.js';
import type { MatchReport } from '../ranked/reports/match-reports.js';
import type { RerunEntry } from '../ranked/rerun/rerun-table.js';
import type { OperatorEntry } from './operator-log.js';

/** In place of the name of a deleted account. */
export const DELETED = '(deleted)';

/** `2030-01-31 18:00Z`, or a dash. */
export function timeText(time: number | null): string {
  return time === null
    ? '-'
    : new Date(time)
        .toISOString()
        .replace('T', ' ')
        .replace(/:\d\d\.\d+Z$/, 'Z');
}

/** Rows as columns of even width. */
export function columns(rows: readonly (readonly string[])[]): string[] {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? 0, cell.length);
    });
  }
  return rows.map((row) =>
    row
      .map((cell, index) => cell.padEnd(widths[index] ?? 0))
      .join('  ')
      .trimEnd(),
  );
}

export function matchRow(match: Match): string[] {
  const players = match.players.map(({ account, name, change }) => {
    const points = change === null ? '' : ` ${shownRating(change.before)} > ${shownRating(change.after)}`;
    return `${name ?? DELETED}${account === match.winner ? ' *' : ''}${points}`;
  });
  return [match.id, match.state, timeText(match.startedAt), match.relay, match.map, players.join(', ')];
}

export function entryRow({ at, operator, action, subject, detail, reason }: OperatorEntry): string[] {
  return [timeText(at), operator, action, subject, detail, reason];
}

/** What came of running a match again. */
export function rerunText(entry: RerunEntry | null): string {
  if (entry === null) return '-';
  const { askedAt, beganAt, ranAt, result, note, retryAt } = entry;
  const now = beganAt !== null ? 'runs now' : askedAt !== null ? 'asked for' : '';
  const last = ranAt === null ? '' : `${result} ${timeText(ranAt)}: ${note}`;
  const next = retryAt === null ? '' : `next try ${timeText(retryAt)}`;
  return [now, last, next].filter((part) => part !== '').join('; ');
}

export function rerunRow(entry: RerunEntry): string[] {
  return [entry.match, rerunText(entry)];
}

/** What no terminal should be handed from a stranger: control and invisible characters. */
const UNPRINTABLE = /[\p{C}\p{Zl}\p{Zp}]/gu;

/** A text of unknown making in quotes, on one line. */
export function quoted(text: string): string {
  return JSON.stringify(text).replace(UNPRINTABLE, (char) => `\\u{${char.codePointAt(0)?.toString(16)}}`);
}

/** The note is quoted, as a player wrote it and it must not pass for a row. */
export function reportRow(
  { match, at, byName, player, playerName, reason, note }: MatchReport,
  recording: string | null,
): string[] {
  const reported = `${playerName ?? DELETED} (${player})`;
  const said = note === '' ? '' : quoted(note);
  return [timeText(at), match, reason, reported, `by ${byName ?? DELETED}`, recording ?? '-', said];
}
