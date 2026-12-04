import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveOlderInstalledStore } from '../../src/maps/store-move.js';

const MANIFEST_TEXT = '{"version":7,"maps":[]}';

describe('moving an older installed store', () => {
  let userData: string;
  const older = () => join(userData, 'maps');
  const moved = () => join(userData, 'installed-maps');
  const olderLayout = async (at = older()) => {
    await mkdir(join(at, 'files', 'generation'), { recursive: true });
    await writeFile(join(at, 'installed.json'), MANIFEST_TEXT);
  };

  beforeEach(async () => {
    userData = await mkdtemp(join(tmpdir(), 'on-store-move-'));
  });
  afterEach(async () => {
    await rm(userData, { recursive: true, force: true });
  });

  it('renames the older folder once, with its manifest and generations', async () => {
    await olderLayout();
    expect(await moveOlderInstalledStore(userData)).toBe('moved');
    expect(await readFile(join(moved(), 'installed.json'), 'utf8')).toBe(MANIFEST_TEXT);
    expect(await readdir(join(moved(), 'files'))).toEqual(['generation']);
    expect((await readdir(userData)).sort()).toEqual(['installed-maps']);
    expect(await moveOlderInstalledStore(userData)).toBe('none');
  });

  it('leaves a profile without an older manifest alone', async () => {
    expect(await moveOlderInstalledStore(userData)).toBe('none');
    await mkdir(join(older(), 'Wielka Kolonizacja'), { recursive: true });
    expect(await moveOlderInstalledStore(userData)).toBe('none');
    expect(await readdir(older())).toEqual(['Wielka Kolonizacja']);
  });

  it('keeps both folders as they are when the new one is there already', async () => {
    await olderLayout();
    await mkdir(moved());
    expect(await moveOlderInstalledStore(userData)).toBe('none');
    expect((await readdir(older())).sort()).toEqual(['files', 'installed.json']);
    expect(await readdir(moved())).toEqual([]);
  });

  it('moves neither a linked manifest nor a linked folder', async () => {
    const elsewhere = await mkdtemp(join(tmpdir(), 'on-store-move-outside-'));
    try {
      await olderLayout(elsewhere);
      await mkdir(older());
      await symlink(join(elsewhere, 'installed.json'), join(older(), 'installed.json'));
      expect(await moveOlderInstalledStore(userData)).toBe('none');
      await rm(older(), { recursive: true });
      await symlink(elsewhere, older());
      expect(await moveOlderInstalledStore(userData)).toBe('none');
      expect(await readdir(userData)).toEqual(['maps']);
    } finally {
      await rm(elsewhere, { recursive: true, force: true });
    }
  });

  it('logs a failed rename and keeps every file', async () => {
    await olderLayout();
    const log = vi.fn();
    const refuse = () => Promise.reject(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
    expect(await moveOlderInstalledStore(userData, refuse, log)).toBe('failed');
    expect(log).toHaveBeenCalledOnce();
    expect((await readdir(older())).sort()).toEqual(['files', 'installed.json']);
    expect(await readdir(userData)).toEqual(['maps']);
  });
});
