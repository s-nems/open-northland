import { GLYPH } from '../../../hud/dom/icons.js';
import { createHudPlane } from '../../../hud/dom/root.js';
import { createSystemConfirm } from '../../../hud/dom/system/confirm.js';
import { createSystemSettings } from '../../../hud/dom/system/settings.js';
import { createHudWindow } from '../../../hud/dom/window.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { messages } from '../../../i18n/index.js';
import { dismissOnBackdropClick } from '../../../view/backdrop-dismiss.js';
import type { SettingsPageStore, SettingsSubset } from '../../../view/settings/page.js';
import { SHELL_GLYPH } from '../shell/glyphs.js';

/** The menu's width in design px, the game's own menu's. */
const MENU_WIDTH = 300;
const ESCAPE_KEY = 'Escape';
const TAB_KEY = 'Tab';
/** What the keyboard walks inside the menu or its settings. */
const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), [tabindex="0"]';

export interface EditorMenuDeps {
  readonly words: EditorMessages['shell']['menu'];
  /** The interface scale of the editor's plane, which the menu takes as it opens. */
  readonly scale: () => number;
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

/** The editor's menu over the map (UI.md "Keyboard": Esc with nothing else to undo). */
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
 * settings page and its stored preferences, less what the editor cannot use, „Pomoc” and „Wróć do menu”.
 * The rest of the page sleeps while it is open; Esc steps back from the settings to the menu, then
 * closes it, and the keyboard returns where it was.
 */
export function createEditorMenu(deps: EditorMenuDeps): EditorMenu {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const copy = messages();
  const own = copy.hud.systemMenuDetails;
  const backdrop = document.createElement('div');
  backdrop.className = 'on-system-backdrop';
  backdrop.hidden = true;
  const plane = createHudPlane(deps.scale());
  plane.element.classList.add('on-system-plane', 'editor-menu');
  backdrop.append(plane.element);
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
  const leave = action(copy.hud.returnToMenu, GLYPH.exit, () => {
    hide();
    deps.leave();
  });
  leave.classList.add('on-system-menu__quit');
  const exits = document.createElement('div');
  exits.className = 'on-system-menu__exits';
  exits.append(leave);
  frame.body.append(resume, settingsButton, help, exits);
  document.body.append(backdrop);

  let previousFocus: Element | null = null;
  let active: HTMLElement = frame.element;
  /** The action the menu's keyboard starts on: „Wróć do edytora”, or the way into the settings it came
   *  back from. */
  let start: HTMLButtonElement = resume;
  /** What the menu made inert, with what each was before. */
  const inert = new Map<HTMLElement, boolean>();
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
    if (!backdrop.hidden) return;
    previousFocus = document.activeElement;
    for (const child of document.body.children) {
      if (child instanceof HTMLElement && child !== backdrop) {
        inert.set(child, child.inert);
        child.inert = true;
      }
    }
    void plane.setUiScale(deps.scale());
    deps.holdMap(true);
    backdrop.hidden = false;
  }
  function hide(): void {
    if (backdrop.hidden) return;
    // Hidden first, so the settings closing with it hear the menu closed.
    backdrop.hidden = true;
    confirm.cancel();
    // Its close medallion hid the settings already; the page still hears it closed.
    settings.close();
    frame.close();
    deps.holdMap(false);
    for (const [element, prior] of inert) element.inert = prior;
    inert.clear();
    const back =
      previousFocus instanceof HTMLElement &&
      previousFocus !== document.body &&
      previousFocus.isConnected &&
      previousFocus.closest('[hidden]') === null
        ? previousFocus
        : deps.home();
    back.focus({ preventScroll: true });
  }
  dismissOnBackdropClick([backdrop], hide);
  // The open menu takes every key: nothing reaches the editor's shell or its stages meanwhile.
  document.addEventListener(
    'keydown',
    (event) => {
      if (backdrop.hidden) return;
      event.stopPropagation();
      if (event.key === ESCAPE_KEY) {
        event.preventDefault();
        if (confirm.isOpen()) confirm.cancel();
        else if (active !== frame.element) showMenu();
        else hide();
        return;
      }
      if (event.key !== TAB_KEY) return;
      const panel = plane.element.querySelector<HTMLElement>('[role="alertdialog"]') ?? active;
      const focusable = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0];
      const last = focusable.at(-1);
      const outside = !panel.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || outside)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || outside)) {
        event.preventDefault();
        first?.focus();
      }
    },
    { signal },
  );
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
    isOpen: () => !backdrop.hidden,
    close: hide,
    dispose() {
      hide();
      lifetime.abort();
      backdrop.remove();
    },
  };
}
