import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { statIfExists, writeFileWithParents } from '../src/files.js';
import {
  collectSourceFiles,
  collectSourceFilesNamed,
  findPathCaseInsensitive,
  pickCaseFoldedEntry,
  resolveSourceFile,
  type SourceRoots,
} from '../src/roots.js';
import { makeTempDir, type TempDir } from './support/game-tree.js';

describe('source roots', () => {
  let tmp: TempDir;
  let game: string;

  const write = (root: string, rel: string, text: string): Promise<void> =>
    writeFileWithParents(join(root, rel), text);

  beforeEach(async () => {
    tmp = await makeTempDir('roots');
    game = join(tmp.path, 'game');
    await mkdir(game, { recursive: true });
  });

  afterEach(() => tmp.cleanup());

  describe('pickCaseFoldedEntry', () => {
    it('picks the exact ask among case twins, and throws when no exact spelling disambiguates', () => {
      // Twins can only coexist on a case-sensitive filesystem; the pure matcher pins the rule everywhere.
      expect(pickCaseFoldedEntry(['TEXT', 'Text'], 'Text', 'd')).toBe('Text');
      expect(() => pickCaseFoldedEntry(['TEXT', 'Text'], 'text', 'd')).toThrow(/case-colliding entries/);
    });
  });

  /**
   * Portability guard for the segment-wise resolution (the shipped trees mix `Text/`/`TEXT/`/`Pol/`/
   * `Strings.ini` casing freely; a case-sensitive Linux CI must still find them). These build a REAL
   * temp tree and resolve against it; the twin tie-break is pinned by the pure matcher above.
   */
  describe('findPathCaseInsensitive', () => {
    it('matches each segment case-insensitively and returns the real on-disk casing', async () => {
      await write(game, join('Text', 'Strings.ini'), 'x');
      expect(await findPathCaseInsensitive(game, ['text', 'strings.ini'])).toBe(
        join(game, 'Text', 'Strings.ini'),
      );
    });
  });

  describe('resolveSourceFile', () => {
    it('resolves every path segment case-insensitively to the real on-disk casing', async () => {
      await write(game, join('Data', 'logic', 'goodtypes.ini'), 'base');
      expect(await resolveSourceFile({ data: game }, join('data', 'LOGIC', 'GoodTypes.INI'))).toBe(
        join(game, 'Data', 'logic', 'goodtypes.ini'),
      );
    });

    // Callers pass both shapes on every platform: `join`ed constants carry the platform separator,
    // ini-borne references arrive forward-slashed from `normalizeAssetPath`. Splitting on the
    // platform `sep` alone silently missed the other shape (armor rows degraded on Windows only).
    it('splits either separator, whichever the caller built the reference with', async () => {
      await write(game, join('Data', 'logic', 'goodtypes.ini'), 'base');
      const roots: SourceRoots = { data: game };
      const resolved = join(game, 'Data', 'logic', 'goodtypes.ini');
      expect(await resolveSourceFile(roots, 'data/logic/goodtypes.ini')).toBe(resolved);
      expect(await resolveSourceFile(roots, 'data\\logic\\goodtypes.ini')).toBe(resolved);
    });
  });

  describe('collectSourceFilesNamed', () => {
    it('lists every match sorted by relative path', async () => {
      await write(game, join('Data', 'maps', 'shared', 'map.dat'), 'x');
      await write(game, join('maps/community', 'mod_only', 'map.dat'), 'x');
      const found = await collectSourceFilesNamed({ data: game }, 'map.dat');
      expect(found).toEqual([
        { rel: 'Data/maps/shared/map.dat', path: join(game, 'Data', 'maps', 'shared', 'map.dat') },
        { rel: 'maps/community/mod_only/map.dat', path: join(game, 'maps/community', 'mod_only', 'map.dat') },
      ]);
    });
  });

  describe('collectSourceFiles', () => {
    it('throws on two paths that differ only in case (a case-insensitive filesystem could serve either)', async ({
      skip,
    }) => {
      // Only a case-sensitive file system can hold both spellings; elsewhere the second write lands on
      // the first file and there is nothing to collide.
      await write(game, join('Data', 'x.pcx'), 'x');
      if ((await statIfExists(join(game, 'data', 'X.PCX'))) !== undefined) skip();
      await write(game, join('data', 'X.PCX'), 'x');
      await expect(collectSourceFiles({ data: game }, (rel) => rel.endsWith('.pcx'))).rejects.toThrow(
        /case-colliding sources .* under /,
      );
    });
  });
});
