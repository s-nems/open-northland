import type { Match } from '../ranked/matches.js';
import { shownRating } from '../ranked/players.js';
import type { OperatorEntry } from './operator-log.js';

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
    return `${name ?? '(deleted)'}${account === match.winner ? ' *' : ''}${points}`;
  });
  return [match.id, match.state, timeText(match.startedAt), match.map, players.join(', ')];
}

export function entryRow({ at, operator, action, subject, detail, reason }: OperatorEntry): string[] {
  return [timeText(at), operator, action, subject, detail, reason];
}
