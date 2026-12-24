import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSessionFile, type SystemVault } from '../../src/account/session-file.js';

const SESSION = { server: 'https://api.example.org', token: 'secret-token' };

/** Reversible and visibly not the text itself. */
const vault = (available: boolean): SystemVault => ({
  isAsyncEncryptionAvailable: async () => available,
  encryptStringAsync: async (text) => Buffer.from([...text].reverse().join('')),
  decryptStringAsync: async (sealed) => ({ result: [...sealed.toString()].reverse().join('') }),
});

describe('the session kept in the profile', () => {
  let folder: string;
  let path: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'shell-account-'));
    path = join(folder, 'account.json');
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('is encrypted by the system and read back by the next launch', async () => {
    await createSessionFile(path, vault(true)).write(SESSION);
    expect(await readFile(path, 'utf8')).not.toContain(SESSION.token);
    await expect(createSessionFile(path, vault(true)).read()).resolves.toEqual(SESSION);
    await createSessionFile(path, vault(true)).write(null);
    await expect(createSessionFile(path, vault(true)).read()).resolves.toBeNull();
  });

  it('is kept without encryption where the system has none', async () => {
    await createSessionFile(path, vault(false)).write(SESSION);
    await expect(createSessionFile(path, vault(false)).read()).resolves.toEqual(SESSION);
  });

  it.skipIf(process.platform === 'win32')('is readable by its owner only', async () => {
    await createSessionFile(path, vault(false)).write(SESSION);
    expect((await stat(path)).mode & 0o077).toBe(0);
  });

  it('counts as none when the system will not decrypt it', async () => {
    await createSessionFile(path, vault(true)).write(SESSION);
    const locked = { ...vault(true), decryptStringAsync: () => Promise.reject(new Error('denied')) };
    await expect(createSessionFile(path, locked).read()).resolves.toBeNull();
  });
});
