import { messages } from '@open-northland/i18n';
import { createSystemConfirm } from '@open-northland/ui/confirm';
import { GLYPH } from '@open-northland/ui/icons';
import type { HudPlane } from '@open-northland/ui/root';
import { createHudWindow } from '@open-northland/ui/window';
import type { SettingsPageStore, SettingsSubset } from '@open-northland/world-view/settings/page';
import { createSystemModal } from '@open-northland/world-view/system/modal';
import { createSystemSettings } from '@open-northland/world-view/system/settings';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { SHELL_GLYPH } from '../shell/glyphs.js';

/** The menu's width in design px, the game's own menu's. */
const MENU_WIDTH = 300;

export interface EditorMenuDeps {
  readonly words: EditorMessages['shell']['menu'];
  /** The editor's HUD plane, whose interface scale the menu follows. */
  readonly hud: Pick<HudPlane, 'element' | 'currentScale'>;
  /** The game's settings as the editor reads and writes them, and what of them it leaves out. */
  readonly settings: SettingsPageStore;
  readonly subset: SettingsSubset;
  /** The settings page closed, whichever way. */
  readonly settingsLeft: () => void;
  /** „Pomoc”: the editor's help. */
  readonly help: () => void;
  /** The way out to the game's menu, which asks first about work no save holds. */
  readonly leave: () => void;
  /** The map holds still under the menu. */
  readonly holdMap: (held: boolean) => void;
  /** Where the keyboard goes as the menu closes when what held it before is gone or was the page: the
   *  gear. */
  readonly home: () => HTMLElement;
}

/** The editor's menu over the map, which Esc opens once it has nothing else to put down. */
export interface EditorMenu {
  open(): void;
  /** Open on the game's settings, as after the view was built anew for them. */
  openSettings(): void;
  isOpen(): boolean;
  close(): void;
  dispose(): void;
}

/**
 * The editor's menu, after the game's own: „Wróć do edytora” with Esc, „Ustawienia” with the game's
 * settings page and its stored preferences, less what the editor cannot use, „Pomoc” and „Wyjdź do menu
 * gry”.
 * The rest of the page sleeps while it is open; Esc steps back from the settings to the menu, then
 * closes it, and the keyboard returns where it was.
 */
export function createEditorMenu(deps: EditorMenuDeps): EditorMenu {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const copy = messages();
  const own = copy.hud.systemMenuDetails;
  const modal = createSystemModal({
    hud: deps.hud,
    panel: () => active,
    escape() {
      if (confirm.isOpen()) confirm.cancel();
      else if (active !== frame.element) showMenu();
      else hide();
    },
    dismiss: () => hide(),
    resized: () => settings.refresh(),
    fallback: deps.home,
    signal,
  });
  const { plane } = modal;
  plane.element.classList.add('editor-menu');
  const frame = createHudWindow(plane.element, {
    title: copy.hud.systemMenu,
    closeLabel: own.backToEditor,
    width: MENU_WIDTH,
    compact: true,
  });
  frame.element.querySelector('.on-window__close')?.remove();
  frame.element.classList.add('on-system-dialog', 'on-system-menu');
  frame.element.setAttribute('role', 'dialog');
  frame.element.setAttribute('aria-modal', 'true');
  const confirm = createSystemConfirm(plane.element);
  const settings = createSystemSettings({
    plane: plane.element,
    settings: deps.settings,
    signal,
    onBack: () => showMenu(),
    onClose: () => hide(),
    confirmRestore: () =>
      confirm.open({
        title: own.restoreTitle,
        message: own.restoreMessage,
        cancel: own.cancel,
        confirm: copy.mainMenu.settings.restoreDefaults,
      }),
    onLeave: () => deps.settingsLeft(),
    labels: { close: own.backToEditor, back: copy.hud.systemMenu },
    subset: deps.subset,
  });

  const action = (label: string, glyph: string, run: () => void): HTMLButtonElement => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'on-button on-system-menu__action';
    control.innerHTML = glyph;
    const name = document.createElement('span');
    name.textContent = label;
    control.append(name);
    control.addEventListener('click', run);
    return control;
  };
  const resume = action(own.backToEditor, GLYPH.next, () => hide());
  resume.classList.add('on-button--primary', 'on-system-menu__resume');
  const esc = document.createElement('kbd');
  esc.textContent = deps.words.escape;
  resume.append(esc);
  const settingsButton = action(copy.mainMenu.items.settings, SHELL_GLYPH.gear, () => showSettings());
  const help = action(deps.words.help, SHELL_GLYPH.help, () => {
    hide();
    deps.help();
  });
  const leave = action(deps.words.leave, GLYPH.exit, () => {
    hide();
    deps.leave();
  });
  leave.classList.add('on-system-menu__quit');
  const exits = document.createElement('div');
  exits.className = 'on-system-menu__exits';
  exits.append(leave);
  frame.body.append(resume, settingsButton, help, exits);

  let active: HTMLElement = frame.element;
  /** The action the menu's keyboard starts on: „Wróć do edytora”, or the way into the settings it came
   *  back from. */
  let start: HTMLButtonElement = resume;
  function showMenu(): void {
    settings.close();
    frame.open();
    active = frame.element;
    start.focus();
  }
  function showSettings(): void {
    start = settingsButton;
    frame.close();
    active = settings.el;
    settings.open();
  }
  function show(): void {
    if (modal.isOpen()) return;
    modal.open();
    deps.holdMap(true);
  }
  function hide(): void {
    if (!modal.isOpen()) return;
    // Closed first, so the settings closing with it hear the menu closed.
    modal.close();
    confirm.cancel();
    // Its close medallion hid the settings already; the page still hears it closed.
    settings.close();
    frame.close();
    deps.holdMap(false);
  }
  return {
    open() {
      show();
      start = resume;
      showMenu();
    },
    openSettings() {
      show();
      showSettings();
    },
    isOpen: () => modal.isOpen(),
    close: hide,
    dispose() {
      hide();
      lifetime.abort();
      modal.dispose();
    },
  };
}
