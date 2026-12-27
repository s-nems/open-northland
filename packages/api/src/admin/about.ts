import { emailAddress } from '@open-northland/data';
import type { Database } from '../db/database.js';
import type { Match } from '../ranked/matches.js';
import { shownRating } from '../ranked/players.js';
import { recordingPath } from '../ranked/recordings/recording-store.js';
import type { ReportFilter } from '../ranked/reports/match-reports.js';
import { type Desk, findAccount, matchOf, noAccount } from './desk.js';
import { changesMade } from './operator-log.js';
import { columns, DELETED, entryRow, matchRow, reportRow, rerunText, timeText } from './text.js';

/** How many rows of a list are shown when nobody says. */
export const DEFAULT_ROWS = 20;

export function aboutMatch(desk: Desk, match: Match): string[] {
  const { database, ranked } = desk;
  const season = ranked.seasons.byId(match.season);
  const { recording } = match;
  return [
    ...columns([
      ['match', match.id],
      ['season', `${match.season} ${season?.name ?? ''}`],
      ['state', match.state],
      ['map', match.map],
      ['speed', String(match.speed)],
      ['relay', match.relay],
      ['started', timeText(match.startedAt)],
      ['ended', `${timeText(match.endedAt)}${match.tick === null ? '' : `, tick ${match.tick}`}`],
      ['ending', match.ending ?? '-'],
      ['weight', String(match.weight ?? '-')],
      ['recording', recordingPath(desk.recordingsDir, match) ?? '-'],
      ...(recording === null ? [] : [['', `${recording.bytes} bytes, ${recording.sha256}`]]),
      ['re-run', rerunText(ranked.reruns.of(match.id))],
    ]),
    '',
    ...columns(
      match.players.map(({ account, name, seat, nation, change }) => [
        `${name ?? DELETED}${account === match.winner ? ' *' : ''}`,
        account,
        `seat ${seat}`,
        `nation ${nation}`,
        change === null ? '' : `${shownRating(change.before)} > ${shownRating(change.after)}`,
        change === null ? '' : `place ${change.placeBefore ?? '-'} > ${change.placeAfter}`,
      ]),
    ),
    ...reportsAbout(desk, { match: match.id }),
    ...changesAbout(database, match.id),
  ];
}

/** By id, address or name. A name also lists everybody who had it before. */
export function aboutPlayersCalled(desk: Desk, player: string): string[] {
  const { accounts } = desk;
  const address = emailAddress(player);
  if (address !== null) {
    const reader = accounts.byEmail(address);
    if (reader === null) throw noAccount(player);
    return aboutPlayer(desk, reader.id);
  }
  const holder = accounts.isDeleted(player) ? player : (findAccount(desk, player)?.id ?? null);
  const former = accounts.formerlyCalled(player, holder);
  const shown = holder ?? former[0]?.id;
  if (shown === undefined) throw noAccount(player);
  const others = [
    ...(holder === null ? [`nobody is called "${player}" now`] : []),
    ...former.map(
      ({ id, name, old, until }) => `${name} (${id}) was called "${old}" until ${timeText(until)}`,
    ),
  ];
  return [...others, ...(others.length === 0 ? [] : ['']), ...aboutPlayer(desk, shown)];
}

function aboutPlayer(desk: Desk, id: string): string[] {
  const { database, accounts, ranked } = desk;
  const account = accounts.byId(id);
  const { players, matches, seasons } = ranked;
  const season = seasons.current();
  const standing = season === null ? null : players.standing(season.id, id);
  return [
    ...columns([
      ['name', account?.name ?? DELETED],
      ['account', id],
      ['made', timeText(account?.createdAt ?? null)],
      ...accounts.formerNames(id).map(({ old, until }) => ['formerly', `${old}, until ${timeText(until)}`]),
      ['banned', players.isBanned(id) ? 'yes' : 'no'],
      ...(season === null
        ? []
        : [
            ['season', `${season.id} ${season.name}`],
            [
              'standing',
              standing === null
                ? '-'
                : `place ${standing.place}, ${shownRating(standing.rating)} points, ${standing.won} won, ${standing.lost} lost`,
            ],
          ]),
    ]),
    '',
    ...columns(matches.list({ player: id }, DEFAULT_ROWS).map(matchRow)),
    ...reportsAbout(desk, { player: id }),
    ...changesAbout(database, id),
  ];
}

/** Each report with the file to watch before judging it. */
export function reportRows(desk: Desk, filter: ReportFilter, rows: number): string[] {
  return columns(
    desk.ranked.reports
      .list(filter, rows)
      .map((report) => reportRow(report, recordingPath(desk.recordingsDir, matchOf(desk, report.match)))),
  );
}

function reportsAbout(desk: Desk, filter: ReportFilter): string[] {
  const reports = reportRows(desk, filter, DEFAULT_ROWS);
  return reports.length === 0 ? [] : ['', ...reports];
}

function changesAbout(database: Database, subject: string): string[] {
  const made = changesMade(database, DEFAULT_ROWS, subject);
  return made.length === 0 ? [] : ['', ...columns(made.map(entryRow))];
}
