// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import { fillHelp } from '../../src/menu/help.js';
import { FLAT_VIEW_LETTER, FRAME_LETTER } from '../../src/shell/keys.js';
import { TOOL_IDS, TOOL_LETTERS } from '../../src/stages/terrain/tools.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
afterEach(() => document.body.replaceChildren());

function help(desktop = false) {
  const body = document.body.appendChild(document.createElement('div'));
  fillHelp(body, words, undefined, undefined, desktop);
  const rowsOf = (root: Element) =>
    new Map(
      [...root.querySelectorAll('.editor-keys tr')].map((row) => [
        row.querySelector('th')?.textContent ?? '',
        row.querySelector('td')?.textContent ?? '',
      ]),
    );
  /** Each group's rows by its title, in the help's order. */
  const groups = new Map(
    [...body.querySelectorAll('.editor-help__group')].map((group) => [
      group.querySelector('h3')?.textContent ?? '',
      rowsOf(group),
    ]),
  );
  return { body, rows: rowsOf(body), groups };
}

describe('the help popover', () => {
  it('gives each Terrain tool a letter of its own, none the shell takes', () => {
    const letters = TOOL_IDS.map((id) => TOOL_LETTERS[id]);
    expect(new Set(letters).size).toBe(letters.length);
    expect(letters).not.toContain(FLAT_VIEW_LETTER);
    expect(letters).not.toContain(FRAME_LETTER);
  });

  it('narrows to the rows that hold the typed words, and says when none does', () => {
    const { body } = help();
    const field = body.querySelector<HTMLInputElement>('.editor-help__search input');
    if (field === null) throw new Error('no search field');
    const shown = () =>
      [...body.querySelectorAll<HTMLElement>('.editor-keys tr')]
        .filter((row) => !row.hidden && row.closest<HTMLElement>('.editor-help__group')?.hidden === false)
        .map((row) => row.querySelector('td')?.textContent ?? '');
    const type = (text: string) => {
      field.value = text;
      field.dispatchEvent(new Event('input'));
    };
    const all = shown().length;
    type('siatk');
    expect(shown()).toEqual([words.help.does.grid]);
    expect(body.querySelector<HTMLElement>('.editor-help__none')?.hidden).toBe(true);
    type('qqqq');
    expect(shown()).toEqual([]);
    expect(body.querySelector<HTMLElement>('.editor-help__none')?.hidden).toBe(false);
    type('');
    expect(shown()).toHaveLength(all);
  });
});
