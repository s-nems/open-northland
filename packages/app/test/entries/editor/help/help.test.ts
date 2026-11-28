// @vitest-environment jsdom
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fillHelp } from '../../../../src/entries/editor/help/help.js';
import { TOOL_IDS, TOOL_LETTERS } from '../../../../src/entries/editor/stages/terrain/tools.js';
import { EDITOR_ZOOM_RANGE } from '../../../../src/entries/editor/view/camera.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
afterEach(() => document.body.replaceChildren());

function help() {
  const body = document.body.appendChild(document.createElement('div'));
  fillHelp(body, words);
  const rows = new Map(
    [...body.querySelectorAll('.editor-keys tr')].map((row) => [
      row.querySelector('th')?.textContent ?? '',
      row.querySelector('td')?.textContent ?? '',
    ]),
  );
  return { body, rows };
}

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

  it('names the game’s own rule cadence and fills every token of its notes', () => {
    const { body } = help();
    const notes = [...body.querySelectorAll('.editor-help__notes li')].map(
      (point) => point.textContent ?? '',
    );
    const seconds = systems.MISSION_EVALUATION_TICKS / TICKS_PER_SECOND;
    expect(notes.some((note) => note.includes(` ${seconds} s`))).toBe(true);
    expect(notes.filter((note) => /[{}]/.test(note))).toEqual([]);
  });
});
