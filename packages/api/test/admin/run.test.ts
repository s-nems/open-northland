import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RankedSettingsFile } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Desk } from '../../src/admin/commands.js';
import { openServedDatabase } from '../../src/admin/open.js';
import { changesMade } from '../../src/admin/operator-log.js';
import { runCommand } from '../../src/admin/run.js';
import { AccountStore } from '../../src/auth/accounts.js';
import { DELETED_ACCOUNTS_NAME, DeletedAccounts } from '../../src/auth/deleted-accounts.js';
import { DATABASE_FILE, openDatabase } from '../../src/db/database.js';
import { Ranked } from '../../src/ranked/ranked.js';
import { DAY_MS, type RankedWorld, rankedWorld, SETTINGS } from '../support/ranked-fixture.js';

describe('operator commands', () => {
  let dir: string;
  /** The running server. */
  let world: RankedWorld;
  /** The operator's own connection to its database. */
  let desk: Desk;
  let ann: string;
  let bea: string;
  const run = async (...argv: string[]): Promise<string> =>
    (await runCommand(desk, argv, 'owner')).join('\n');
  const places = () =>
    world.ranked.ladder.page(1, { region: null, nameKey: '' }, 0).rows.map(({ name }) => name);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-admin-'));
    const path = join(dir, DATABASE_FILE);
    world = rankedWorld(path);
    const database = openServedDatabase(path);
    const now = () => world.now;
    const ranked = new Ranked({ database, settings: { current: async () => SETTINGS }, now });
    const deleted = new DeletedAccounts(join(dir, DELETED_ACCOUNTS_NAME), () => undefined);
    const accounts = new AccountStore(database, now, deleted);
    const settingsPath = join(dir, 'ranked.json');
    desk = { database, ranked, accounts, settingsPath, recordingsDir: '/recordings', reruns: true };
    world.ranked.seasons.start('First');
    ann = world.join('Ann');
    bea = world.join('Bea');
  });
  afterEach(async () => {
    desk.database.close();
    world.database.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('asks the running server for a re-run and tells what came of it', async () => {
    world.start('m', ann, bea);
    await expect(run('match', 'rerun', 'm')).rejects.toThrow(/still runs/);
    world.end('m', { state: 'review', winner: ann, ending: 'map' });
    await expect(run('match', 'rerun', 'm')).rejects.toThrow(/no recording/);
    world.ranked.matches.attachRecording('m', { sha256: 'hash', bytes: 10 });
    await run('match', 'rerun', 'm');
    expect(world.ranked.reruns.nextWaiting()).toBe('m');
    expect(await run('match', 'show', 'm')).toMatch(/re-run +asked for/);
    world.ranked.reruns.end('m', 'undecided', 'the match was still open');
    expect(await run('match', 'show', 'm')).toMatch(/undecided .*: the match was still open/);
    expect(await run('rerun', 'list')).toMatch(/^m +undecided/);
    desk = { ...desk, reruns: false };
    await expect(run('match', 'rerun', 'm')).rejects.toThrow(/API_RANKED_CONTENT_URL/);
  });

  it('changes nothing without a reason and signs what it changes', async () => {
    world.play('m', ann, bea, 1);
    await expect(run('match', 'void', 'm')).rejects.toThrow(/--why/);
    expect(places()).toEqual(['Ann', 'Bea']);
    await run('match', 'void', 'm', '--why', 'arranged');
    expect(places()).toEqual([]);
    await run('match', 'settle', 'm', '--winner', 'bea', '--why', 'was honest', '--by', 'helper');
    expect(places()).toEqual(['Bea', 'Ann']);
    expect(changesMade(world.database, 10, 'm')).toMatchObject([
      {
        operator: 'helper',
        action: 'match settle',
        detail: `was voided, winner ${bea}`,
        reason: 'was honest',
      },
      { operator: 'owner', action: 'match void', detail: 'was settled', reason: 'arranged' },
    ]);
  });

  it('voids all the matches named or none of them', async () => {
    world.play('one', ann, bea, 1);
    world.play('two', ann, bea, 2);
    await expect(run('match', 'void', 'one', 'three', '--why', 'typo')).rejects.toThrow(/no match three/);
    expect(world.ranked.matches.byId('one')?.state).toBe('settled');
    expect(changesMade(world.database, 10, null)).toEqual([]);
    await run('match', 'void', 'one', 'two', '--why', 'both');
    expect(places()).toEqual([]);
  });

  it('renames an account at once and keeps no name in the log', async () => {
    world.accounts.rename(ann, 'Rude name');
    await expect(run('player', 'rename', 'rude name', 'Bea', '--why', 'rude')).rejects.toThrow(/taken/);
    await run('player', 'rename', 'rude name', 'Polite', '--why', 'rude');
    expect(world.accounts.byId(ann)?.name).toBe('Polite');
    // Its own name again must not end the owner's wait for the next one.
    await expect(run('player', 'rename', 'Polite', 'Polite', '--why', 'typo')).rejects.toThrow(/already/);
    expect(world.accounts.rename(ann, 'Rude name')).toMatchObject({ reason: 'tooSoon' });
    expect(JSON.stringify(changesMade(world.database, 10, ann))).not.toMatch(/Rude|Polite/);
  });

  it('bans and unbans, each once', async () => {
    await run('player', 'ban', ann, '--why', 'insults');
    expect(world.ranked.players.isBanned(ann)).toBe(true);
    await expect(run('player', 'ban', 'Ann', '--why', 'again')).rejects.toThrow(/already/);
    await run('player', 'unban', 'Ann', '--why', 'apology');
    expect(world.ranked.players.isBanned(ann)).toBe(false);
  });

  it('deletes an account as its owner can, once, and nothing of it stays in the file', async () => {
    world.play('m', ann, bea, 1);
    const path = join(dir, DATABASE_FILE);
    world.accounts.rename(ann, 'Forget Me');
    world.database.checkpoint();
    expect((await readFile(path)).includes('Forget Me')).toBe(true);
    await expect(run('player', 'delete', ann)).rejects.toThrow(/--why/);
    expect(await run('player', 'delete', ann, '--why', 'asked by mail')).toBe(
      `Forget Me (${ann}) is deleted`,
    );
    expect(world.accounts.byId(ann)).toBeNull();
    expect(places()).toEqual([null, 'Bea']);
    for (const kept of [path, `${path}-wal`]) {
      expect((await readFile(kept)).includes('Forget Me'), kept).toBe(false);
    }
    expect(await run('player', 'delete', ann, '--why', 'again')).toBe(`${ann} was deleted before`);
    expect(changesMade(world.database, 10, null)).toMatchObject([
      { action: 'player delete', subject: ann, detail: '', reason: 'asked by mail' },
    ]);
    expect(await readFile(join(dir, DELETED_ACCOUNTS_NAME), 'utf8')).toBe(`${ann}\n`);
  });

  it('deletes nobody by a name, and shows whose it is and was', async () => {
    const mia = world.join('Mia');
    world.accounts.rename(ann, 'Anna');
    world.now += 31 * DAY_MS;
    world.accounts.rename(bea, 'Ann');
    await expect(run('player', 'delete', 'Ann', '--why', 'asked by mail')).rejects.toThrow(/player show/);
    expect(world.accounts.byId(bea)).not.toBeNull();
    const until = 'until 2030-01-01 00:00Z';
    const about = (id: string, name: string) => `\\nname +${name}\\naccount +${id}\\nmade +2030-01-01`;
    expect(await run('player', 'show', 'ann')).toMatch(
      new RegExp(`^Anna \\(${ann}\\) was called "Ann" ${until}\\n${about(bea, 'Ann')}.*\\nformerly +Bea, `),
    );
    world.accounts.erase(bea);
    expect(await run('player', 'show', 'Ann')).toMatch(
      new RegExp(`^nobody is called "Ann" now\\nAnna .* ${until}\\n${about(ann, 'Anna')}`),
    );
    expect(await run('player', 'show', 'mia')).toMatch(new RegExp(`^name +Mia\\naccount +${mia}`));
    world.database.run("INSERT INTO account_emails VALUES (?, 'mia@mail.example', 'pol', 0)", mia);
    expect(await run('player', 'show', 'Mia@mail.example')).toBe(await run('player', 'show', mia));
    await expect(run('player', 'show', 'ann@mail.example')).rejects.toThrow(/no account/);
  });

  it('deletes the accounts of a list that are there, and tells of a line that is no id', async () => {
    const list = join(dir, 'list.txt');
    const unknown = '0123456789abcdef';
    await writeFile(list, `${ann.slice(0, 7)}\u001b\nBea\n${ann}\r\n\n${unknown}\n${ann}`);
    expect(await run('player', 'delete', '--from', list)).toBe(
      [
        `${ann} is deleted`,
        `passed over, as it is no account id: "${ann.slice(0, 7)}\\u001b"`,
        'passed over, as it is no account id: "Bea"',
        '1 deleted, 0 deleted before, 1 not in this database',
      ].join('\n'),
    );
    await writeFile(list, `${ann}\n${unknown}\n`);
    expect(await run('player', 'delete', '--from', list)).toBe(
      '0 deleted, 1 deleted before, 1 not in this database',
    );
    await writeFile(list, 'Bea\n');
    await expect(run('player', 'delete', '--from', list)).rejects.toThrow(/holds no account id/);
    expect(world.accounts.byId(bea)).not.toBeNull();
    expect(changesMade(world.database, 10, null)).toMatchObject([{ subject: ann, detail: 'from a list' }]);
    await expect(run('player', 'delete', 'Bea', '--from', list, '--why', 'x')).rejects.toThrow(
      /one account id/,
    );
  });

  it('starts a season at a time that exists and names its zone', async () => {
    for (const at of ['2030-01-02T18:00', '2030-02-31T18:00+01:00', '2030-01-02T24:00Z'])
      await expect(run('season', 'start', 'Second', '--at', at), at).rejects.toThrow(/no real time/);
    await run('season', 'start', 'Second', '--at', '2030-01-02T18:00+01:00');
    expect(world.ranked.seasons.list()[0]?.startsAt).toBe(Date.UTC(2030, 0, 2, 17));
    await run('season', 'start', 'Later', '--at', '2030-01-05T18:00Z', '--replace');
    expect(world.ranked.seasons.list().map(({ name }) => name)).toEqual(['Later', 'First']);
  });

  it('reads and decides matches of a deleted account by its id, and changes nothing about it', async () => {
    world.start('m', ann, bea);
    world.end('m', { state: 'review', winner: ann, ending: 'map' });
    world.ranked.reports.add({ match: 'm', by: bea, player: ann, reason: 'cheating', note: '' });
    world.accounts.erase(ann);
    expect(await run('match', 'list', '--player', ann)).toMatch(/^m +review/);
    expect(await run('report', 'list', '--player', ann)).toMatch(/cheating +\(deleted\)/);
    await run('match', 'settle', 'm', '--winner', ann, '--why', 'was honest');
    expect(await run('player', 'show', ann)).toMatch(/^name +\(deleted\)$.*place 1, .*m +settled/ms);
    await expect(run('player', 'show', 'Ann')).rejects.toThrow(/no account/);
    await expect(run('player', 'ban', ann, '--why', 'x')).rejects.toThrow(/no account/);
    await expect(run('player', 'rename', ann, 'Anna', '--why', 'x')).rejects.toThrow(/no account/);
  });

  it('tells whether the settings take new matches', async () => {
    const check = async (settings: Partial<RankedSettingsFile>) => {
      await writeFile(desk.settingsPath, JSON.stringify({ ...SETTINGS, ...settings }));
      return run('settings', 'check');
    };
    expect(await check({})).toBe('ok: 3 maps\ntakes new matches');
    expect(await check({ accepting: false })).toMatch(/takes no new matches: accepting/);
    const closesAt = '2030-01-01T18:00Z';
    expect(await check({ closesAt })).toMatch(/takes new matches until 2030-01-01 18:00Z/);
    world.now += DAY_MS;
    expect(await check({ closesAt })).toMatch(/takes no new matches since 2030-01-01 18:00Z/);
  });

  it('refuses what it does not know instead of guessing', async () => {
    await expect(run('match', 'delete', 'm')).rejects.toThrow(/no command "match delete"/);
    await expect(run('match', 'void', 'm', '--winner', 'Ann', '--why', 'x')).rejects.toThrow(/usage/);
    await expect(run('player', 'show')).rejects.toThrow(/usage: player show/);
    await expect(run('player', 'show', 'Nobody')).rejects.toThrow(/no account/);
    await expect(run('match', 'list', '--state', 'lost')).rejects.toThrow(/no match state/);
  });

  it('lists what players reported, a note never passing for more than one row', async () => {
    world.play('m', ann, bea, 1);
    const note = 'line\nm  settled\u001b[2J\u202e';
    world.ranked.reports.add({ match: 'm', by: ann, player: bea, reason: 'abuse', note });
    const listed = await run('report', 'list', '--player', 'Bea');
    expect(listed).toMatch(/m +abuse +Bea \(\w+\) +by Ann +- +"line\\nm {2}settled\\u001b\[2J\\u\{202e\}"$/);
    expect(await run('report', 'list', '--player', 'Ann')).toBe('');
    expect(await run('match', 'show', 'm')).toContain('abuse');
    expect(await run('player', 'show', 'Bea')).toContain('abuse');
  });

  it('names the file of the recording wherever a match is judged', async () => {
    world.play('m', ann, bea, 1);
    world.ranked.reports.add({ match: 'm', by: ann, player: bea, reason: 'cheating', note: '' });
    expect(await run('match', 'show', 'm')).toMatch(/^recording +-$/m);
    world.ranked.matches.attachRecording('m', { sha256: 'hash', bytes: 10 });
    expect(await run('match', 'show', 'm')).toMatch(
      /^recording +\/recordings\/m\.jsonl\.gz\n +10 bytes, hash$/m,
    );
    expect(await run('report', 'list')).toMatch(/cheating .*by Ann +\/recordings\/m\.jsonl\.gz$/);
  });

  it('shows what there is about matches, players, seasons and accounts', async () => {
    world.play('m', ann, bea, 1);
    world.now += DAY_MS;
    world.start('open', ann, bea);
    await run('match', 'settle', 'm', '--winner', 'Ann', '--why', 'was honest');
    expect(await run('match', 'list', '--player', 'Ann', '--state', 'settled')).toMatch(
      /^m .*Ann \* 1500 > 1601, Bea 1500 > 1499$/,
    );
    expect(await run('match', 'list', '--relay', 'na')).toBe('');
    expect(await run('match', 'list', '--relay', 'eu')).toMatch(/^open +running +\S+ \S+ +eu .*\nm +settled/);
    expect(await run('match', 'show', 'm')).toMatch(/place - > 1.*was honest/s);
    expect(await run('player', 'show', 'bea')).toMatch(/place 2, 1499 points, 0 won, 1 lost.*open +running/s);
    expect(await run('season', 'list')).toMatch(/running .*1 pending +First/);
    expect(await run('accounts', 'count')).toMatch(/accounts +2\n/);
    expect(await run('log')).toMatch(/owner +match settle +m .*was honest/);
  });
});

it('opens only a database that a server of the same build made', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'on-api-admin-'));
  const path = join(dir, DATABASE_FILE);
  try {
    expect(() => openServedDatabase(path)).toThrow(/no database/);
    openDatabase(path, [{ name: 'old', sql: 'CREATE TABLE old (text TEXT) STRICT;' }]).database.close();
    expect(() => openServedDatabase(path)).toThrow(/step 1/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
