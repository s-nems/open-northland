import { beforeAll, expect, it } from 'vitest';
import { importFailureText } from '../../../../src/entries/editor/map-file/refusal.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const MIB = 1024 * 1024;
let words: EditorMessages['mapFile'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).mapFile;
});

it('says what is wrong with the file, the map’s documents as the game lists them, or the room it lacked', () => {
  const said = (failure: Parameters<typeof importFailureText>[0]) => importFailureText(failure, words, 'pl');
  expect(said({ kind: 'zip', refusal: 'tooLarge' })).toMatch(
    /^Plik jest większy niż największa mapa \(\d+,?\d* MiB\)\.$/,
  );
  expect(said({ kind: 'zip', refusal: 'locked' })).toBe(
    'Plik jest zaszyfrowany albo spakowany sposobem, którego gra nie odczyta.',
  );
  expect(
    said({
      kind: 'unreadable',
      stage: {
        stage: 'version',
        refusals: [{ reason: 'version.newer', params: { format: 2, release: '0.12.0' } }],
        omitted: 0,
      },
    }),
  ).toBe('Zrobiona w wersji 0.12.0. Zaktualizuj grę, żeby na niej zagrać.');
  expect(said({ kind: 'assets' })).toContain('obrazu albo nagrania');
  expect(said({ kind: 'full', where: 'disk', needs: 26 * MIB })).toBe('Za mało miejsca na tę mapę (26 MiB).');
  expect(said({ kind: 'failed', message: 'quota' })).toBe('Nie udało się wczytać mapy.');
});
