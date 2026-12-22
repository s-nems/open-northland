import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { contentFile } from '../../vite/serve-content.js';

/** The dev server's boundary between a crafted URL and the rest of the developer's disk. */
describe('contentFile', () => {
  let tmp: string;
  let root: string;

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'opennorthland-serve-content-'));
    root = join(tmp, 'content');
    await mkdir(join(root, 'maps'), { recursive: true });
    await writeFile(join(root, 'maps', 'two words.json'), '{}');
    await writeFile(join(tmp, 'outside.txt'), 'x');
    await mkdir(`${root}-evil`, { recursive: true });
    await writeFile(join(`${root}-evil`, 'x.txt'), 'x');
  });

  afterEach(() => rm(tmp, { recursive: true, force: true }));

  it('rejects traversal out of the root even when the target exists', async () => {
    expect(await contentFile(root, '/../outside.txt')).toBeUndefined();
    expect(await contentFile(root, '/maps/../../outside.txt')).toBeUndefined();
    expect(await contentFile(root, '/%2e%2e/outside.txt')).toBeUndefined();
    expect(await contentFile(root, '/../content-evil/x.txt')).toBeUndefined();
  });
});
