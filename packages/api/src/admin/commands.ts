import { readFile } from 'node:fs/promises';
import {
  ACCOUNT_ID,
  checkAccountName,
  emailAddress,
  instant,
  RANKED_MATCH_STATES,
  type RankedSettingsFile,
} from '@open-northland/data';
import type { AccountRow, AccountStore } from '../auth/accounts.js';
import { readIdList } from '../auth/deleted-accounts.js';
import { accountNameKey } from '../auth/name-key.js';
import type { Database } from '../db/database.js';
import type { Match, Verdict } from '../ranked/matches.js';
import { shownRating } from '../ranked/players.js';
import type { Ranked } from '../ranked/ranked.js';
import { recordingPath } from '../ranked/recordings/recording-store.js';
import type { ReportFilter } from '../ranked/reports/match-reports.js';
import { seasonState } from '../ranked/seasons.js';
import { parseRankedSettings } from '../ranked/settings.js';
import { changesMade } from './operator-log.js';
import {
  columns,
  DELETED,
  entryRow,
  matchRow,
  quoted,
  reportRow,
  rerunRow,
  rerunText,
  timeText,
} from './text.js';

const DEFAULT_ROWS = 20;
const WEEK_MS = 7 * 86_400_000;
/** In place of a player: the match ended without a result. */
const NO_WINNER = 'none';

/** Every option a command may take, besides `--why` and `--by`. */
export const OPTIONS = {
  at: { type: 'string' },
  from: { type: 'string' },
  replace: { type: 'boolean' },
  winner: { type: 'string' },
  match: { type: 'string' },
  player: { type: 'string' },
  season: { type: 'string' },
  state: { type: 'string' },
  relay: { type: 'string' },
  limit: { type: 'string' },
} as const;
type OptionName = keyof typeof OPTIONS;

/** What a command works with. */
export interface Desk {
  readonly database: Database;
  readonly accounts: AccountStore;
  readonly ranked: Ranked;
  /** Where the server reads `ranked.json`. */
  readonly settingsPath: string;
  /** Where the server keeps the recordings of matches. */
  readonly recordingsDir: string;
  /** Whether the server runs matches again. */
  readonly reruns: boolean;
}

export interface Call {
  readonly args: readonly string[];
  readonly options: { readonly [Name in OptionName]?: string | boolean | undefined };
}

/** What a change did: the lines to print, and what of it goes to the operator's log. */
export interface Change {
  readonly lines: readonly string[];
  readonly log: readonly { readonly subject: string; readonly detail: string }[];
}

interface CommandShape {
  /** The arguments as the help shows them. */
  readonly usage: string;
  readonly about: string;
  /** How many arguments it takes, at least and at most. */
  readonly takes: readonly [number, number];
  readonly options?: readonly OptionName[];
}

export type Command = CommandShape &
  (
    | { readonly read: (desk: Desk, call: Call) => readonly string[] | Promise<readonly string[]> }
    /** Runs in one transaction with its log. */
    | {
        readonly change: (desk: Desk, call: Call) => Change;
        /** Whether it takes `--why`; a function where that depends on how it is called, and its usage says so. */
        readonly needsReason: boolean | ((call: Call) => boolean);
      }
  );

export const COMMANDS: Readonly<Record<string, Command>> = {
  'season start': {
    usage: '<name> [--at <time>] [--replace]',
    about:
      'start a season now or at a time like 2030-01-31T18:00+01:00, which ends the one before; --replace first takes back the latest season, which must still wait for its start or have no match, and the one before it goes on until the new start',
    takes: [1, 1],
    options: ['at', 'replace'],
    needsReason: false,
    change: ({ ranked }, { args: [name = ''], options }) => {
      const at = text(options.at);
      const season = ranked.seasons.start(name, at === null ? null : timeOf(at), options.replace === true);
      const starts = `season ${season.id} "${season.name}" starts ${timeText(season.startsAt)}`;
      return { lines: [starts], log: [{ subject: String(season.id), detail: starts }] };
    },
  },
  'season list': {
    usage: '',
    about: 'every season, the newest first',
    takes: [0, 0],
    read: ({ ranked }) =>
      columns(
        ranked.seasons
          .list()
          .map((season) => [
            String(season.id),
            seasonState(season, ranked.now()),
            `${timeText(season.startsAt)} to ${timeText(season.endsAt)}`,
            `${season.pending} pending`,
            season.name,
          ]),
      ),
  },
  'match list': {
    usage: '[--player <player>] [--season <id>] [--state <state>] [--relay <id>] [--limit <rows>]',
    about: `the latest matches; a state is one of ${RANKED_MATCH_STATES.join(', ')}`,
    takes: [0, 0],
    options: ['player', 'season', 'state', 'relay', 'limit'],
    read: (desk, { options }) => {
      const player = text(options.player);
      const season = text(options.season);
      const wanted = text(options.state);
      const state = RANKED_MATCH_STATES.find((known) => known === wanted);
      if (wanted !== null && state === undefined) throw new Error(`no match state is called ${wanted}`);
      const filter = {
        player: player === null ? undefined : playerOf(desk, player),
        season: season === null ? undefined : numberOf(season),
        state,
        relay: text(options.relay) ?? undefined,
      };
      return columns(desk.ranked.matches.list(filter, rowsOf(options)).map(matchRow));
    },
  },
  'match show': {
    usage: '<match>',
    about: 'everything about one match, with the file of its recording',
    takes: [1, 1],
    read: (desk, { args: [id = ''] }) => aboutMatch(desk, matchOf(desk, id)),
  },
  'match void': {
    usage: '<match>...',
    about: 'take matches back; the points of their season are counted anew',
    takes: [1, Number.POSITIVE_INFINITY],
    needsReason: true,
    change: (desk, { args }) => {
      const voided = args.map((id) => {
        const { state } = matchOf(desk, id);
        if (state === 'voided') throw new Error(`${id} is voided already`);
        desk.ranked.matches.void(id);
        return { subject: id, detail: `was ${state}` };
      });
      return { lines: columns(args.map((id) => matchRow(matchOf(desk, id)))), log: voided };
    },
  },
  'match settle': {
    usage: `<match> --winner <player or ${NO_WINNER}>`,
    about: 'decide a match, whatever was decided before',
    takes: [1, 1],
    options: ['winner'],
    needsReason: true,
    change: (desk, { args: [id = ''], options }) => {
      const named = text(options.winner);
      if (named === null) throw new Error(`name the winner with --winner, or --winner ${NO_WINNER}`);
      const { state } = matchOf(desk, id);
      const verdict: Verdict =
        named === NO_WINNER
          ? { state: 'noResult', ending: 'operator' }
          : { state: 'settled', winner: playerOf(desk, named), ending: 'operator' };
      desk.ranked.matches.decide(id, verdict, 'operator');
      const winner = 'winner' in verdict ? verdict.winner : NO_WINNER;
      return {
        lines: columns([matchRow(matchOf(desk, id))]),
        log: [{ subject: id, detail: `was ${state}, winner ${winner}` }],
      };
    },
  },
  'match rerun': {
    usage: '<match>',
    about: 'let the running server run a match again from its recording, within half a minute',
    takes: [1, 1],
    needsReason: false,
    change: (desk, { args: [id = ''] }) => {
      const { state, recording } = matchOf(desk, id);
      if (!desk.reruns) throw new Error('this server runs no match again: set API_RANKED_CONTENT_URL');
      if (state === 'running') throw new Error(`${id} still runs`);
      if (recording === null) throw new Error(`${id} has no recording`);
      desk.ranked.reruns.ask(id);
      return {
        lines: [`asked; "match show ${id}" tells what came of it`],
        log: [{ subject: id, detail: `was ${state}` }],
      };
    },
  },
  'rerun list': {
    usage: '[--limit <rows>]',
    about: 'the latest matches run again and what came of it',
    takes: [0, 0],
    options: ['limit'],
    read: ({ ranked }, { options }) => columns(ranked.reruns.list(rowsOf(options)).map(rerunRow)),
  },
  'report list': {
    usage: '[--match <match>] [--player <reported player>] [--limit <rows>]',
    about: 'what players reported about each other, the latest first, with the recordings of the matches',
    takes: [0, 0],
    options: ['match', 'player', 'limit'],
    read: (desk, { options }) => {
      const player = text(options.player);
      const filter = {
        match: text(options.match),
        player: player === null ? null : playerOf(desk, player),
      };
      return reportRows(desk, filter, rowsOf(options));
    },
  },
  'player show': {
    usage: '<player>',
    about:
      'an account with its id, the time it was made and its former names, its standing and its latest matches; a player is a name, here a former one or an e-mail address too, or an account id, which a deleted account keeps',
    takes: [1, 1],
    read: (desk, { args: [player = ''] }) => aboutPlayersCalled(desk, player),
  },
  'player rename': {
    usage: '<player> <new name>',
    about: 'give an account another name; its owner can change it after 30 days',
    takes: [2, 2],
    needsReason: true,
    change: (desk, { args: [player = '', raw = ''] }) => {
      const { id, name } = accountOf(desk, player);
      const checked = checkAccountName(raw);
      if (!checked.ok) throw new Error(`"${raw}" is no account name: ${checked.problem}`);
      if (checked.name === name) throw new Error(`${name} is called so already`);
      // The wait since the owner's own last rename does not hold the operator up.
      desk.database.run('UPDATE accounts SET renamed_at = NULL WHERE id = ?', id);
      const renamed = desk.accounts.rename(id, checked.name);
      if (!renamed.done) throw new Error(`"${checked.name}" cannot be given: ${renamed.reason}`);
      return { lines: [`${id} is now ${renamed.account.name}`], log: [{ subject: id, detail: '' }] };
    },
  },
  'player ban': {
    usage: '<player>',
    about: 'keep an account from new ranked matches; its matches and its place stay',
    takes: [1, 1],
    needsReason: true,
    change: (desk, call) => setBanned(desk, call, true),
  },
  'player unban': {
    usage: '<player>',
    about: 'let it play again',
    takes: [1, 1],
    needsReason: true,
    change: (desk, call) => setBanned(desk, call, false),
  },
  'player delete': {
    usage: '<account id> --why "<reason>", or --from <file>',
    about:
      'delete an account for good, as its owner can; "player show <name>" prints the id; --from takes a file with an account id on each line, like the deleted-accounts.txt beside the database, and passes over what is gone already or is no id',
    takes: [0, 1],
    options: ['from'],
    needsReason: ({ options }) => options.from === undefined,
    change: (desk, { args: [id], options }) => {
      const list = text(options.from);
      if (list !== null && id === undefined) return deleteListed(desk, list);
      if (list !== null || id === undefined) throw new Error('give one account id, or a list with --from');
      if (desk.accounts.isDeleted(id)) return { lines: [`${id} was deleted before`], log: [] };
      const account = desk.accounts.byId(id);
      // Never by a name: somebody else may hold it by now, or one that looks like it.
      if (account === null) throw new Error(`no account has the id "${id}"; "player show <name>" prints it`);
      desk.accounts.erase(id);
      return { lines: [`${account.name} (${id}) is deleted`], log: [{ subject: id, detail: '' }] };
    },
  },
  'accounts count': {
    usage: '',
    about: 'how many accounts there are',
    takes: [0, 0],
    read: ({ database, ranked }) => {
      const count = (sql: string, ...values: number[]): string =>
        String(database.get<{ total: number }>(`SELECT count(*) AS total ${sql}`, ...values)?.total ?? 0);
      return columns([
        ['accounts', count('FROM accounts WHERE deleted_at IS NULL')],
        ['made in the last 7 days', count('FROM accounts WHERE created_at > ?', ranked.now() - WEEK_MS)],
        ['deleted', count('FROM accounts WHERE deleted_at IS NOT NULL')],
        ['played a ranked match', count('FROM (SELECT DISTINCT account_id FROM match_players)')],
        ['banned from ranked', count('FROM ranked_bans')],
      ]);
    },
  },
  'settings check': {
    usage: '[<file>]',
    about:
      'judge a ranked.json as the server would, the live one when none is named, and tell whether it takes new matches',
    takes: [0, 1],
    read: async ({ settingsPath, ranked }, { args: [path = settingsPath] }) => {
      const settings = parseRankedSettings(await readFile(path));
      if (!settings.ok) throw new Error(`${path}: ${settings.reason}`);
      return [`ok: ${settings.value.pool.length} maps`, takesMatches(settings.value, ranked.now())];
    },
  },
  log: {
    usage: '[<account, match or season id>] [--limit <rows>]',
    about: 'the changes operators made, the latest first',
    takes: [0, 1],
    options: ['limit'],
    read: ({ database }, { args: [subject = null], options }) =>
      columns(changesMade(database, rowsOf(options), subject).map(entryRow)),
  },
};

function takesMatches({ accepting, closesAt }: RankedSettingsFile, now: number): string {
  if (!accepting) return 'takes no new matches: accepting is false';
  if (closesAt === null) return 'takes new matches';
  const closes = Date.parse(closesAt);
  const which = now < closes ? 'takes new matches until' : 'takes no new matches since';
  return `${which} ${timeText(closes)}: closesAt`;
}

function setBanned(desk: Desk, { args: [player = ''] }: Call, banned: boolean): Change {
  const { id, name } = accountOf(desk, player);
  if (!desk.ranked.players.setBanned(id, banned)) throw new Error(`${name} is so already`);
  const lines = [`${name} is ${banned ? 'banned from new ranked matches' : 'no longer banned'}`];
  return { lines, log: [{ subject: id, detail: '' }] };
}

/** Deletes the accounts of a list that are there. A line that is no id, such as one a crash cut short, is
 *  told of and passed over, never taken for a name, which may be somebody else's by now. */
function deleteListed({ accounts }: Desk, path: string): Change {
  const lines = readIdList(path);
  const ids = lines.filter((line) => ACCOUNT_ID.test(line));
  const strange = lines.filter((line) => !ACCOUNT_ID.test(line));
  if (ids.length === 0 && strange.length > 0) throw new Error(`${path} holds no account id`);
  const erased = ids.filter((id) => accounts.erase(id));
  const before = ids.filter((id) => accounts.isDeleted(id)).length - erased.length;
  return {
    lines: [
      ...erased.map((id) => `${id} is deleted`),
      ...strange.map((line) => `passed over, as it is no account id: ${quoted(line)}`),
      `${erased.length} deleted, ${before} deleted before, ${ids.length - erased.length - before} not in this database`,
    ],
    log: erased.map((id) => ({ subject: id, detail: 'from a list' })),
  };
}

function aboutMatch(desk: Desk, match: Match): string[] {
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

/** The player of an id, a mail address or a name, there after everybody else who had that name: whoever writes to
 *  the operator may mean the one they gave up, and the address they write from tells whose account it is. */
function aboutPlayersCalled(desk: Desk, player: string): string[] {
  const { database, accounts } = desk;
  const address = emailAddress(player);
  if (address !== null) {
    const sql = 'SELECT account_id AS id FROM account_emails WHERE address = ?';
    const reader = database.get<{ id: string }>(sql, address);
    if (reader === undefined) throw noAccount(player);
    return aboutPlayer(desk, reader.id);
  }
  const holder = accounts.isDeleted(player) ? player : (findAccount(desk, player)?.id ?? null);
  const former = database.all<{ id: string; name: string; old: string; until: number }>(
    `SELECT accounts.id, accounts.name, name_history.name AS old, max(replaced_at) AS until
     FROM name_history JOIN accounts ON accounts.id = account_id
     WHERE name_history.name_key = ? AND accounts.id IS NOT ? GROUP BY accounts.id ORDER BY until DESC`,
    accountNameKey(player),
    holder,
  );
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
  const former = database.all<{ name: string; until: number }>(
    'SELECT name, replaced_at AS until FROM name_history WHERE account_id = ? ORDER BY replaced_at DESC',
    id,
  );
  return [
    ...columns([
      ['name', account?.name ?? DELETED],
      ['account', id],
      ['made', timeText(account?.createdAt ?? null)],
      ...former.map((old) => ['formerly', `${old.name}, until ${timeText(old.until)}`]),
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
function reportRows(desk: Desk, filter: ReportFilter, rows: number): string[] {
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

function matchOf({ ranked }: Desk, id: string): Match {
  const match = ranked.matches.byId(id);
  if (match === null) throw new Error(`there is no match ${id}`);
  return match;
}

/** An account by its id or its name. The id goes first, so nobody passes for another by taking its id as a
 *  name. */
function findAccount({ accounts }: Desk, player: string): AccountRow | null {
  return accounts.byId(player) ?? accounts.byName(player);
}

function accountOf(desk: Desk, player: string): AccountRow {
  const account = findAccount(desk, player);
  if (account === null) throw noAccount(player);
  return account;
}

function noAccount(player: string): Error {
  return new Error(`there is no account "${player}"`);
}

/** The account id of a player, deleted ones included: their matches keep it. */
function playerOf(desk: Desk, player: string): string {
  return desk.accounts.isDeleted(player) ? player : accountOf(desk, player).id;
}

function text(option: string | boolean | undefined): string | null {
  return typeof option === 'string' ? option : null;
}

function rowsOf(options: Call['options']): number {
  const limit = text(options.limit);
  return limit === null ? DEFAULT_ROWS : numberOf(limit);
}

function numberOf(raw: string): number {
  if (!/^\d{1,9}$/.test(raw)) throw new Error(`${raw} is no number`);
  return Number(raw);
}

/** The server may run in another time zone than its operator, so a time names its own. */
function timeOf(raw: string): number {
  if (!instant.safeParse(raw).success) {
    throw new Error(`${raw} is no real time with its offset, like 2030-01-31T18:00+01:00`);
  }
  return Date.parse(raw);
}
