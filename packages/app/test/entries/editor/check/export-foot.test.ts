// @vitest-environment jsdom
import type { ProblemRow } from '@open-northland/editor/check';
import { beforeAll, expect, it } from 'vitest';
import { createExportFoot } from '../../../../src/entries/editor/check/export-foot.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages['check']['foot'];

/** A row of check `check` in section `section`, blocking play or not. */
const row = (
  section: ProblemRow['section'],
  check: ProblemRow['check'],
  blocksPlay: boolean,
): ProblemRow => ({
  section,
  check,
  stage: 'players',
  message: { key: check, params: {} },
  findings: [],
  blocksPlay,
});
const REFUSAL = row('blocks', 'playable.personSeatWithoutUnit', true);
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
  foot.show([row('warning', 'rules.wildSeatUnread', false)]);
  expect([press?.textContent, note()]).toEqual([words.save, words.note]);
  foot.show([REFUSAL, REFUSAL, REFUSAL]);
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

it('makes a draft of a map without players, whose first steps block play in place of the refusal', () => {
  const foot = createExportFoot(words, 'pl', async () => undefined);
  foot.show([row('todo', 'players.addPlayers', true), row('todo', 'texts.writeDescription', false)]);
  expect(foot.element.querySelector('button')?.textContent).toBe('Zapisz do pliku (wersja robocza)');
});
