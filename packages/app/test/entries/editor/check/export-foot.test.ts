// @vitest-environment jsdom
import { beforeAll, expect, it } from 'vitest';
import { createExportFoot } from '../../../../src/entries/editor/check/export-foot.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages['check']['foot'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).check.foot;
});

it('offers the file of a map the game plays, a draft while it refuses the map, and waits for a file written', async () => {
  let saves = 0;
  let end: () => void = () => undefined;
  const foot = createExportFoot(words, 'pl', () => {
    saves += 1;
    return new Promise<void>((resolve) => {
      end = resolve;
    });
  });
  const press = foot.element.querySelector('button');
  const note = (): string => foot.element.querySelector('p')?.textContent ?? '';
  foot.show(0);
  expect([press?.textContent, note()]).toEqual([words.save, words.note]);
  foot.show(3);
  expect(press?.textContent).toBe('Zapisz do pliku (wersja robocza)');
  expect(note()).toContain('bo 3 problemy blokują grę');
  press?.click();
  press?.click();
  expect([saves, press?.getAttribute('aria-disabled')]).toEqual([1, 'true']);
  end();
  await Promise.resolve();
  await Promise.resolve();
  expect(press?.getAttribute('aria-disabled')).not.toBe('true');
});
