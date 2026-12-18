import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMapFileSaver, mapFileName } from '../../src/maps/map-file.js';

const ZIP = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0]);

describe('saving a map’s file through the shell', () => {
  let root = '';
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'on-desktop-map-file-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('writes the file where the author chose, over one that was there, leaving nothing beside it', async () => {
    const path = join(root, 'Dolina.zip');
    await writeFile(path, 'older');
    const offered: string[] = [];
    const save = createMapFileSaver(async (name) => {
      offered.push(name);
      return path;
    });
    expect(await save('Wąwóz (wersja robocza).zip', ZIP)).toEqual({ kind: 'saved', name: 'Dolina.zip' });
    expect(offered).toEqual(['Wąwóz (wersja robocza).zip']);
    expect(new Uint8Array(await readFile(path))).toEqual(ZIP);
    expect(await readdir(root)).toEqual(['Dolina.zip']);
  });

  it('writes a file whose name is as long as a file system takes, staging it under a short name', async () => {
    // 254 characters and bytes: as long as a name gets wherever a file system counts either.
    const name = `${'a'.repeat(250)}.zip`;
    const save = createMapFileSaver(async () => join(root, name));
    expect(await save(name, ZIP)).toEqual({ kind: 'saved', name });
    expect(await readdir(root)).toEqual([name]);
    expect(() => mapFileName(`${'ж'.repeat(126)}.zip`)).toThrow();
  });

  it('writes nothing when the author closes the dialog, and says why a write failed', async () => {
    expect(await createMapFileSaver(async () => undefined)('Dolina.zip', ZIP)).toEqual({ kind: 'cancelled' });
    const failing = createMapFileSaver(
      async () => join(root, 'missing', 'Dolina.zip'),
      async () => {
        throw new Error('ENOSPC: no space left on device');
      },
    );
    expect(await failing('Dolina.zip', ZIP)).toEqual({
      kind: 'failed',
      message: 'ENOSPC: no space left on device',
    });
    // A write that fails in place takes what it staged with it: a folder of that name is in the way.
    await mkdir(join(root, 'Dolina.zip'));
    await writeFile(join(root, 'Dolina.zip', 'kept.txt'), 'kept');
    const blocked = createMapFileSaver(async () => join(root, 'Dolina.zip'));
    expect(await blocked('Dolina.zip', ZIP)).toMatchObject({ kind: 'failed' });
    expect(await readdir(root)).toEqual(['Dolina.zip']);
    expect(await readdir(join(root, 'Dolina.zip'))).toEqual(['kept.txt']);
  });

  it('refuses a name with a path, a control character or another extension, and bytes no map’s zip holds', async () => {
    for (const name of [
      '../Dolina.zip',
      'C:\\Dolina.zip',
      'a/b.zip',
      'Dolina\u0000.zip',
      'Dolina\u0085.zip',
      'Dolina.exe',
      '.zip',
      7,
    ])
      expect(() => mapFileName(name), String(name)).toThrow();
    // A saved fragment goes out under an ending of its own.
    expect(mapFileName('Wyspa.fragment')).toBe('Wyspa.fragment');
    const save = createMapFileSaver(async () => join(root, 'Dolina.zip'));
    await expect(save('Dolina.zip', 'bytes')).rejects.toThrow();
    await expect(save('Dolina.zip', new Uint8Array(MAX_MAP_ZIP_BYTES + 1))).rejects.toThrow();
    expect(await readdir(root)).toEqual([]);
  });
});
