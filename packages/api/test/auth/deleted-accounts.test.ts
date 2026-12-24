import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccountStore } from '../../src/auth/accounts.js';
import { DELETED_ACCOUNTS_NAME, DeletedAccounts } from '../../src/auth/deleted-accounts.js';
import { DATABASE_FILE, type Database, openDatabase } from '../../src/db/database.js';

describe('the list of deleted accounts', () => {
  let dir: string;
  let list: string;
  let logged: { readonly event: string; readonly fields?: Record<string, unknown> | undefined }[];
  const open: Database[] = [];

  /** The accounts of a server that starts on the database in `file`. */
  const start = (file: string) => {
    const deleted = new DeletedAccounts(list, (event, fields) => logged.push({ event, fields }));
    const { database } = openDatabase(join(dir, file));
    open.push(database);
    deleted.catchUp(database);
    return { database, accounts: new AccountStore(database, Date.now, deleted) };
  };
  const account = (accounts: AccountStore, name: string): string =>
    accounts.create({ name, terms: 1, passwordHash: null, recoveryHash: null })?.id ?? expect.fail(name);
  const listed = async () => (await readFile(list, 'utf8')).split('\n').filter((line) => line !== '');

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-deleted-'));
    list = join(dir, DELETED_ACCOUNTS_NAME);
    logged = [];
  });
  afterEach(async () => {
    for (const database of open.splice(0)) database.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('knows what a database put back from a copy has forgotten, and keeps it', async () => {
    const { database, accounts } = start(DATABASE_FILE);
    const [ann, bea] = [account(accounts, 'Ann'), account(accounts, 'Bea')];
    accounts.erase(ann);
    database.run('VACUUM INTO ?', join(dir, 'copy.sqlite'));
    accounts.erase(bea);
    accounts.erase(bea);
    expect(await listed()).toEqual([ann, bea]);

    const restored = start('copy.sqlite');
    expect(restored.accounts.byId(bea)?.name).toBe('Bea');
    expect(logged).toEqual([{ event: 'deleted accounts are back', fields: { accounts: 1, list } }]);
    expect(await listed()).toEqual([ann, bea]);
  });

  it('gets the deletions it missed at the next start', async () => {
    const { database, accounts } = start(DATABASE_FILE);
    const ann = account(accounts, 'Ann');
    await rm(list);
    await mkdir(list);
    // Not to be written, which costs the deletion nothing.
    expect(accounts.erase(ann)).toBe(true);
    expect(logged.map(({ event }) => event)).toEqual(['list of deleted accounts not written']);
    database.close();
    open.length = 0;
    await rm(list, { recursive: true });
    await writeFile(list, 'half a li');
    start(DATABASE_FILE);
    expect(await listed()).toContain(ann);
  });
});
