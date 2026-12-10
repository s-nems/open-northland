import type { EditorMessages } from '../../../i18n/editor/index.js';
import { desktopMaps } from '../../../view/platform/desktop-bridge.js';
import { createAgentPanel } from '../../agent-panel/panel.js';
import { createPopover, type Popover } from '../../controls/popover.js';
import type { ToastActions } from '../../controls/toast.js';
import { fillHelp } from '../../menu/help.js';
import { createEditorMenu, type EditorMenuDeps } from '../../menu/menu.js';
import type { EditorSettings } from '../../menu/settings.js';
import type { ShellLanding } from '../navigation/landing.js';
import type { TopBar } from './bar.js';

export interface TopMenusDeps extends Pick<EditorMenuDeps, 'hud' | 'leave' | 'holdMap'> {
  readonly words: EditorMessages;
  readonly top: Pick<TopBar, 'agent' | 'help' | 'menu'>;
  readonly frame: HTMLElement;
  /** The save state's popover, the first of the shell's. */
  readonly save: Popover;
  readonly settings: EditorSettings;
  /** The settings page closed on a setting the view takes only when built anew: build it, landing where
   *  `landing` says. */
  readonly rebuild: (landing: ShellLanding | null) => void;
  /** The keys of the clean and the see-through view, which the help names. */
  readonly keys: { readonly clean: string; readonly seeThrough: string };
  readonly toast: (text: string, actions?: ToastActions) => void;
}

/** The shell's popovers, one open at a time, and the top bar's AI switch, help and menu. */
export interface TopMenus {
  /** Joins `popover` to the shell's, which `anchor` opens and closes. */
  register(popover: Popover, anchor: HTMLButtonElement): void;
  /** Opens or closes `popover`, closing the others. */
  toggle(popover: Popover): void;
  closePopovers(): void;
  /** The popover open now, which takes the keys. */
  openPopover(): Popover | undefined;
  toggleHelp(): void;
  openMenu(): void;
  /** Opens the menu on the game's settings. */
  openSettings(): void;
  menuOpen(): boolean;
  dispose(): void;
}

export function createTopMenus(deps: TopMenusDeps): TopMenus {
  const { words, top, settings } = deps;
  const shell = words.shell;
  const popovers: Popover[] = [deps.save];
  const help = createPopover(deps.frame, top.help, 'editor-help', shell.help);
  fillHelp(help.body, words, deps.keys.clean, deps.keys.seeThrough, desktopMaps() !== null, () =>
    help.place(),
  );
  popovers.push(help);
  const agent = createAgentPanel({
    words: words.agent,
    anchor: top.agent,
    frame: deps.frame,
    toast: deps.toast,
    scale: () => deps.hud.currentScale(),
  });
  popovers.push(agent.popover);
  const toggle = (popover: Popover): void => {
    for (const other of popovers) if (other !== popover) other.close();
    popover.toggle();
  };
  const closePopovers = (): void => {
    for (const popover of popovers) popover.close();
  };
  const toggleHelp = (): void => toggle(help);
  const menu = createEditorMenu({
    words: shell.menu,
    hud: deps.hud,
    settings: settings.store,
    subset: settings.subset,
    settingsLeft() {
      if (!settings.takeRebuild()) return;
      // After the task that closed the page, which the view built anew takes up where the menu stood.
      const landing = menu.isOpen() ? { kind: 'menu' as const } : null;
      queueMicrotask(() => deps.rebuild(landing));
    },
    help: () => toggleHelp(),
    leave: deps.leave,
    holdMap: deps.holdMap,
    home: () => top.menu,
  });
  top.menu.addEventListener('click', () => {
    closePopovers();
    menu.open();
  });
  top.help.addEventListener('click', toggleHelp);
  top.agent.addEventListener('click', () => toggle(agent.popover));
  return {
    register(popover, anchor) {
      popovers.push(popover);
      anchor.addEventListener('click', () => toggle(popover));
    },
    toggle,
    closePopovers,
    openPopover: () => popovers.find((popover) => popover.open),
    toggleHelp,
    openMenu: () => menu.open(),
    openSettings: () => menu.openSettings(),
    menuOpen: () => menu.isOpen(),
    dispose() {
      help.dispose();
      agent.dispose();
      menu.dispose();
    },
  };
}
