import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { contentDataPack, gameVersion } from '../../build/game-version.js';

it('reads a release version and falls back to dev without one', () => {
  expect(gameVersion('0.0.1')).toBe('0.0.1');
  expect(gameVersion('1.2.3-rc.1')).toBe('1.2.3-rc.1');
  expect(gameVersion(undefined)).toBe('dev');
  expect(gameVersion('')).toBe('dev');
});

it('rejects a tag name or a partial version', () => {
  expect(() => gameVersion('v0.0.1')).toThrow(/semantic version/);
  expect(() => gameVersion('0.1')).toThrow(/semantic version/);
});

it("names the content's data pack from its build stamp, and none without a sound one", async () => {
  const root = await mkdtemp(join(tmpdir(), 'on-data-pack-'));
  try {
    expect(contentDataPack(root)).toBeNull();
    const pack = 'ab'.repeat(32);
    await writeFile(join(root, 'build-stamp.json'), JSON.stringify({ archiveSha256: pack, irVersion: 1 }));
    expect(contentDataPack(root)).toBe(pack);
    await writeFile(join(root, 'build-stamp.json'), JSON.stringify({ archiveSha256: 'AB12' }));
    expect(contentDataPack(root)).toBeNull();
    await writeFile(join(root, 'build-stamp.json'), '{');
    expect(contentDataPack(root)).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
