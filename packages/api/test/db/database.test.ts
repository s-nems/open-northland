import { chmod, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DATABASE_FILE, type Database, MEMORY_DATABASE, openDatabase } from '../../src/db/database.js';

const NOTES = { name: 'notes', sql: 'CREATE TABLE notes (text TEXT NOT NULL) STRICT;' };
const TAGS = { name: 'tags', sql: "CREATE TABLE tags (text TEXT) STRICT; INSERT INTO tags VALUES ('new');" };
const BROKEN = { name: 'broken', sql: 'CREATE TABLE half (text TEXT) STRICT; CREATE TABLE notes (x TEXT);' };

describe('openDatabase', () => {
  const open: Database[] = [];
  const dirs: string[] = [];
  const track = (database: Database): Database => {
    open.push(database);
    return database;
  };
  const file = async (): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), 'on-api-db-'));
    dirs.push(dir);
    return join(dir, 'made', DATABASE_FILE);
  };
  const texts = (database: Database, table: string): string[] =>
    database.all<{ text: string }>(`SELECT text FROM ${table}`).map(({ text }) => text);
  afterEach(async () => {
    for (const database of open.splice(0)) database.close();
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  it('runs only the steps a database lacks and keeps its rows', async () => {
    const path = await file();
    const first = openDatabase(path, [NOTES]);
    expect(first.migrated).toEqual(['notes']);
    first.database.run('INSERT INTO notes VALUES (?)', 'kept');
    first.database.close();
    const second = openDatabase(path, [NOTES, TAGS]);
    track(second.database);
    expect(second.migrated).toEqual(['tags']);
    expect(texts(second.database, 'notes')).toEqual(['kept']);
  });

  it('leaves a database as it was when a step fails or a newer build wrote it', async () => {
    const path = await file();
    openDatabase(path, [NOTES]).database.close();
    expect(() => openDatabase(path, [NOTES, TAGS, BROKEN])).toThrow(/already exists/);
    const { database, migrated } = openDatabase(path, [NOTES, TAGS]);
    expect(migrated).toEqual(['tags']);
    database.close();
    expect(() => openDatabase(path, [NOTES])).toThrow(/newer build/);
  });

  it('refuses a database whose step was changed after it ran, but not one explained better', async () => {
    const path = await file();
    openDatabase(path, [NOTES]).database.close();
    const reworded = { ...NOTES, sql: `-- What players wrote.\n${NOTES.sql.replace(' (', '\n  (')}` };
    openDatabase(path, [reworded]).database.close();
    const changed = { ...NOTES, sql: 'CREATE TABLE notes (text TEXT NOT NULL, at INTEGER) STRICT;' };
    expect(() => openDatabase(path, [changed, TAGS])).toThrow(/another step 1 \(notes\)/);
    expect(openDatabase(path, [NOTES, TAGS]).migrated).toEqual(['tags']);
  });

  it('lets a second connection to the file write between transactions, never inside one', async () => {
    const path = await file();
    const server = track(openDatabase(path, [NOTES]).database);
    const operator = track(openDatabase(path, [NOTES]).database);
    operator.run('INSERT INTO notes VALUES (?)', 'operator');
    server.transaction(() => {
      server.run('INSERT INTO notes VALUES (?)', 'server');
      expect(texts(operator, 'notes')).toEqual(['operator']);
    });
    expect(texts(operator, 'notes')).toEqual(['operator', 'server']);
  });

  // Windows keeps no such modes.
  it.skipIf(process.platform === 'win32')(
    'keeps the file and what lies beside it to its own user, in a directory open to all',
    async () => {
      const path = join(dirname(dirname(await file())), DATABASE_FILE);
      await chmod(dirname(path), 0o755);
      const modes = () =>
        Promise.all(
          [path, `${path}-wal`, `${path}-shm`].map(async (each) =>
            ((await stat(each)).mode & 0o777).toString(8),
          ),
        );
      const made = openDatabase(path, [NOTES]).database;
      expect(await modes()).toEqual(['600', '600', '600']);
      made.close();
      await chmod(path, 0o644);
      track(openDatabase(path, [NOTES]).database);
      expect(await modes()).toEqual(['600', '600', '600']);
    },
  );

  it('leaves nothing of a deleted row in the file after a checkpoint', async () => {
    const path = await file();
    const database = track(openDatabase(path, [NOTES]).database);
    database.run('INSERT INTO notes VALUES (?)', 'a name to forget');
    database.checkpoint();
    expect((await readFile(path)).includes('a name to forget')).toBe(true);
    database.run('DELETE FROM notes');
    database.checkpoint();
    for (const kept of [path, `${path}-wal`]) {
      expect((await readFile(kept)).includes('a name to forget'), kept).toBe(false);
    }
  });

  it('puts off what waits for a commit to the outermost one, and drops it with a transaction undone', () => {
    const database = track(openDatabase(MEMORY_DATABASE, [NOTES]).database);
    const done: string[] = [];
    database.transaction(() => {
      database.transaction(() => database.afterCommit(() => done.push('nested')));
      expect(done).toEqual([]);
    });
    expect(done).toEqual(['nested']);
    expect(() =>
      database.transaction(() => {
        database.afterCommit(() => done.push('undone'));
        throw new Error('crash');
      }),
    ).toThrow('crash');
    database.transaction(() => undefined);
    database.afterCommit(() => done.push('at once'));
    expect(done).toEqual(['nested', 'at once']);
  });

  it('commits a transaction whole or not at all, nested ones included', () => {
    const database = track(openDatabase(MEMORY_DATABASE, [NOTES]).database);
    const add = (text: string) => database.run('INSERT INTO notes VALUES (?)', text);
    expect(() =>
      database.transaction(() => {
        add('first');
        database.transaction(() => add('nested'));
        throw new Error('crash');
      }),
    ).toThrow('crash');
    expect(() =>
      database.transaction(async () => {
        add('async');
      }),
    ).toThrow(/asynchronous/);
    database.transaction(() => add('whole'));
    expect(texts(database, 'notes')).toEqual(['whole']);
  });
});
