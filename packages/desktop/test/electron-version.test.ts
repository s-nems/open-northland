import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const PACKAGED = /^electronVersion: (\S+)$/m;

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

it('packages the Electron release the lockfile installs, which the shell is tested on', () => {
  const lock = JSON.parse(read('../../../package-lock.json'));
  const packaged = PACKAGED.exec(read('../electron-builder.yml'))?.[1];
  expect(packaged).toBe(lock.packages['node_modules/electron'].version);
});
