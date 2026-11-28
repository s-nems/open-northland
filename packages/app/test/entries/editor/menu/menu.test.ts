// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorMenu, type EditorMenu } from '../../../../src/entries/editor/menu/menu.js';
import { editorSettingsSubset } from '../../../../src/entries/editor/menu/settings.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { defaultSettings } from '../../../../src/view/settings/store.js';

/** What the menu hears as the editor's plane changes size. */
let resized = (): void => undefined;
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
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
const action = (label: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>('.on-system-menu__action')].find(
    (button) => button.textContent?.startsWith(label) === true,
  );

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

  it('opens the game’s settings without what the editor cannot use, Esc stepping back to the menu first', async () => {
    const { menu, asked } = await openedMenu();
    menu.open();
    action('Ustawienia')?.click();
    const tabs = [...document.querySelectorAll('.main-menu__settings-tab')].map((tab) => tab.textContent);
    expect(tabs).toEqual(['Grafika', 'Rozgrywka']);
    expect(document.querySelector('[data-settings-focus="selection-style:0"]')).toBeNull();
    pressEscape();
    expect([menu.isOpen(), asked.at(-1)]).toEqual([true, 'settings left']);
    pressEscape();
    expect(menu.isOpen()).toBe(false);
  });

  it('follows the editor’s interface scale while open and leaves a bug report open over it awake', async () => {
    const { menu, hud } = await openedMenu();
    const report = document.body.appendChild(document.createElement('div'));
    report.className = 'on-report';
    menu.open();
    action('Ustawienia')?.click();
    hud.scale = 1.5;
    resized();
    const plane = document.querySelector<HTMLElement>('.editor-menu');
    expect([plane?.style.getPropertyValue('--hud-scale'), report.inert === true]).toEqual(['1.5', false]);
  });

  it('gives the keyboard to the gear on closing where the page held it before', async () => {
    const { menu, editor, gear } = await openedMenu();
    editor.blur();
    menu.open();
    pressEscape();
    expect(document.activeElement).toBe(gear);
  });

  it('closes for the help and for the way out, which asks first itself', async () => {
    const { menu, asked } = await openedMenu();
    menu.open();
    action('Pomoc')?.click();
    menu.open();
    action('Wyjdź do menu gry')?.click();
    expect(asked.filter((step) => step === 'help' || step === 'leave')).toEqual(['help', 'leave']);
    expect(menu.isOpen()).toBe(false);
  });
});
