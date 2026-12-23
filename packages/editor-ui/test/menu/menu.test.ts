// @vitest-environment jsdom

import { defaultSettings } from '@open-northland/client-shell/settings/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { createEditorMenu, type EditorMenu } from '../../src/menu/menu.js';
import { editorSettingsSubset } from '../../src/menu/settings.js';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
/** The menus a test made, each disposed after it so none keeps the document's keys. */
const made: EditorMenu[] = [];
afterEach(() => {
  for (const menu of made.splice(0)) menu.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** The menu over a page whose one control held the keyboard, logging what it asked of the editor. */
async function openedMenu() {
  const words = await loadEditorMessages('pol');
  const asked: string[] = [];
  const editor = document.body.appendChild(document.createElement('button'));
  const gear = document.body.appendChild(document.createElement('button'));
  editor.focus();
  const hud = { element: document.createElement('div'), scale: 1 };
  const menu = createEditorMenu({
    words: words.shell.menu,
    hud: { element: hud.element, currentScale: () => hud.scale },
    settings: {
      current: defaultSettings,
      update: async () => true,
      pinnedUiScale: null,
      effectiveUiScaleFor: (factor) => factor,
    },
    subset: editorSettingsSubset(() => words.shell.menu.settingsNote),
    settingsLeft: () => asked.push('settings left'),
    help: () => asked.push('help'),
    leave: () => asked.push('leave'),
    holdMap: (held) => asked.push(held ? 'map held' : 'map free'),
    home: () => gear,
  });
  made.push(menu);
  return { menu, asked, editor, gear, hud };
}
const pressEscape = (): void => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
};

describe('the editor’s menu', () => {
  it('holds the map and the rest of the page while open, and gives the keyboard back on Esc', async () => {
    const { menu, asked, editor } = await openedMenu();
    menu.open();
    expect([menu.isOpen(), editor.inert === true, document.activeElement?.textContent]).toEqual([
      true,
      true,
      'Wróć do edytoraEsc',
    ]);
    // A key pressed meanwhile never reaches the editor's own listeners.
    let reached = false;
    window.addEventListener('keydown', () => {
      reached = true;
    });
    pressEscape();
    expect([menu.isOpen(), editor.inert === true, document.activeElement, reached]).toEqual([
      false,
      false,
      editor,
      false,
    ]);
    expect(asked).toEqual(['map held', 'map free']);
  });
});
