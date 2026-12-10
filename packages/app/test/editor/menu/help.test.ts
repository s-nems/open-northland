// @vitest-environment jsdom
import { STAGES } from '@open-northland/editor/model';
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fillHelp } from '../../../src/editor/menu/help.js';
import {
  CLIPBOARD_LETTERS,
  FIRST_STAGE_DIGIT,
  FLAT_VIEW_LETTER,
  FRAME_LETTER,
  GRID_LETTER,
  LARGER_BARE_KEY,
  LARGER_KEY,
  LAST_STAGE_DIGIT,
  SEARCH_LETTER,
  SMALLER_BARE_KEY,
  SMALLER_KEY,
} from '../../../src/editor/shell/keys.js';
import { REMOVE_KEYS } from '../../../src/editor/stages/objects/tools/keys.js';
import { ALL_LETTER, DELETE_KEY, RENAME_KEY } from '../../../src/editor/stages/rules/list/keys.js';
import { KEY_NAMES as REGION_KEYS } from '../../../src/editor/stages/terrain/region/keys.js';
import { TOOL_IDS, TOOL_LETTERS } from '../../../src/editor/stages/terrain/tools.js';
import { EDITOR_ZOOM_RANGE } from '../../../src/editor/view/camera.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
afterEach(() => document.body.replaceChildren());

const ctrl = (letter: string) => `Ctrl + ${letter.toUpperCase()}`;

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
/** What a row says it does, with the stages it works on after it. */
const scoped = (does: string, ...stages: (typeof STAGES)[number][]) =>
  `${does} (${stages.map((stage) => words[stage].name).join(words.shell.listJoiner)})`;

describe('the help popover', () => {
  it('lists every Terrain tool by the letter that arms it, and the zoom range of the camera', () => {
    const { rows } = help();
    for (const id of TOOL_IDS)
      expect(rows.get(TOOL_LETTERS[id].toUpperCase())).toBe(words.terrain.tools[id].name);
    const percent = (scale: number) => Math.round(scale * 100);
    expect(rows.get(words.shell.mouse.wheel)).toContain(
      `${percent(EDITOR_ZOOM_RANGE.min)}-${percent(EDITOR_ZOOM_RANGE.max)}%`,
    );
    expect(rows.get('Ctrl + Z')).toBe(words.help.does.undo);
  });

  it('reads its groups in working order, the wheel row that sizes the brush beside the size keys', () => {
    const { groups } = help();
    const titles = words.help.groups;
    expect([...groups.keys()]).toEqual([
      titles.view,
      titles.tools,
      titles.terrain,
      titles.objects,
      titles.selection,
      titles.lists,
      titles.editing,
      titles.saving,
    ]);
    const tools = [...(groups.get(titles.tools)?.keys() ?? [])];
    const sizes = `${SMALLER_KEY} ${LARGER_KEY} / ${SMALLER_BARE_KEY} ${LARGER_BARE_KEY}`;
    expect(tools.indexOf(`Alt + ${words.shell.mouse.wheel}`)).toBe(tools.indexOf(sizes) + 1);
    expect(groups.get(titles.view)?.has(`Alt + ${words.shell.mouse.wheel}`)).toBe(false);
  });

  it('names the stages each selection, list and table key works on, by the keys the code binds', () => {
    const { groups } = help();
    const { does } = words.help;
    const selection = groups.get(words.help.groups.selection);
    expect(selection?.get(ctrl(CLIPBOARD_LETTERS.duplicate))).toBe(scoped(does.duplicate, 'objects'));
    expect(selection?.get([...REMOVE_KEYS].join(', '))).toBe(scoped(does.remove, 'objects'));
    expect(selection?.get(ctrl(CLIPBOARD_LETTERS.all))).toBe(scoped(does.all, 'terrain', 'objects'));
    expect(selection?.get(REGION_KEYS.move)).toBe(scoped(does.move, 'terrain'));
    // Both stages bind the clipboard and the whole map to the same letters.
    expect([REGION_KEYS.copy, REGION_KEYS.cut, REGION_KEYS.paste, REGION_KEYS.all]).toEqual(
      [CLIPBOARD_LETTERS.copy, CLIPBOARD_LETTERS.cut, CLIPBOARD_LETTERS.paste, CLIPBOARD_LETTERS.all].map(
        ctrl,
      ),
    );
    for (const what of selection?.values() ?? []) expect(what).toMatch(/\(.+\)$/);
    const lists = groups.get(words.help.groups.lists);
    expect(lists?.get(ctrl(ALL_LETTER))).toBe(scoped(does.allRules, 'rules'));
    expect(lists?.get(DELETE_KEY)).toBe(scoped(does.removeRule, 'rules'));
    expect(lists?.get(RENAME_KEY)).toBe(scoped(does.renameFolder, 'rules'));
    expect(lists?.get('Tab, Shift + Tab')).toBe(scoped(does.nextCell, 'texts'));
  });

  it('lists framing, the grid, the stage digits and the search by the keys the shell reads', () => {
    const { rows } = help();
    const { does } = words.help;
    expect(rows.get(FRAME_LETTER.toUpperCase())).toBe(does.fit);
    expect(rows.get(FLAT_VIEW_LETTER.toUpperCase())).toBe(does.flat);
    expect(rows.get(ctrl(GRID_LETTER))).toBe(does.grid);
    expect(rows.get(ctrl(SEARCH_LETTER))).toBe(does.search);
    expect(LAST_STAGE_DIGIT - FIRST_STAGE_DIGIT + 1).toBe(STAGES.length);
    expect(rows.get(`${FIRST_STAGE_DIGIT}-${LAST_STAGE_DIGIT}`)).toBe(
      `otwiera etap, od ${words.terrain.name} do ${words.check.name}`,
    );
  });

  it('gives each Terrain tool a letter of its own, none the shell takes', () => {
    const letters = TOOL_IDS.map((id) => TOOL_LETTERS[id]);
    expect(new Set(letters).size).toBe(letters.length);
    expect(letters).not.toContain(FLAT_VIEW_LETTER);
    expect(letters).not.toContain(FRAME_LETTER);
  });

  it('names the game’s own rule cadence and fills every token of its notes', () => {
    const { body } = help();
    const notes = [...body.querySelectorAll('.editor-help__notes li')].map(
      (point) => point.textContent ?? '',
    );
    const seconds = systems.MISSION_EVALUATION_TICKS / TICKS_PER_SECOND;
    expect(notes.some((note) => note.includes(` ${seconds} s`))).toBe(true);
    expect(notes.filter((note) => /[{}]/.test(note))).toEqual([]);
  });

  it('tells where the maps folder opens and that its files take hand edits on the desktop alone', () => {
    const folderNote = (desktop: boolean) =>
      [...help(desktop).body.querySelectorAll('.editor-help__notes li')]
        .map((point) => point.textContent ?? '')
        .find((note) => note.includes('pliki JSON'));
    expect(folderNote(false)).toBeUndefined();
    document.body.replaceChildren();
    expect(folderNote(true)).toContain('przycisk „Otwórz folder map”');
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
