// @vitest-environment jsdom
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fillHelp } from '../../../../src/entries/editor/help/help.js';
import { EDITOR_ZOOM_RANGE } from '../../../../src/entries/editor/view/camera.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
afterEach(() => document.body.replaceChildren());

function help() {
  const done: string[] = [];
  const body = document.body.appendChild(document.createElement('div'));
  const pages = fillHelp(body, {
    words,
    showHints: () => done.push('hints'),
    openKnowledge: () => done.push('knowledge'),
    leave: () => done.push('leave'),
  });
  const shown = () =>
    [...body.querySelectorAll<HTMLElement>('.editor-help__page')].filter((page) => !page.hidden);
  return { body, pages, shown, done };
}

describe('the help popover', () => {
  it('opens on how rules run in Reguły, counting the game’s own checks, and on the mouse and keys elsewhere, with the camera’s zoom range', () => {
    const { pages, shown } = help();
    pages.openAt('rules');
    const [rules] = shown();
    expect(shown()).toHaveLength(1);
    expect(rules?.getAttribute('aria-label')).toBe(words.help.pages.rules);
    const points = [...(rules?.querySelectorAll('li') ?? [])].map((point) => point.textContent ?? '');
    const seconds = systems.MISSION_EVALUATION_TICKS / TICKS_PER_SECOND;
    expect(points).toHaveLength(5);
    expect(points[0]).toContain(` ${seconds} `);
    pages.openAt('objects');
    const [controls] = shown();
    expect(controls?.getAttribute('aria-label')).toBe(words.help.pages.controls);
    const percent = (scale: number) => `${Math.round(scale * 100)}%`;
    expect(controls?.textContent).toContain(
      `${percent(EDITOR_ZOOM_RANGE.min)} do ${percent(EDITOR_ZOOM_RANGE.max)}`,
    );
  });

  it('turns its pages from its tabs and leads to the hints, Knowledge and the menu', () => {
    const { body, shown, done } = help();
    const tabs = [...body.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs[1]?.click();
    expect(shown()[0]?.getAttribute('aria-label')).toBe(words.help.pages.stages);
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false']);
    for (const way of body.querySelectorAll<HTMLButtonElement>('.editor-help__ways button')) way.click();
    expect(done).toEqual(['hints', 'knowledge', 'leave']);
  });
});
