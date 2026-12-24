import { downloadDiagnosticsBundle } from '@open-northland/client-shell/diag/bundle';
import { openBugReportForm } from '@open-northland/client-shell/diag/report/flow';
import { downloadTraceFile, isTraceRecording } from '@open-northland/client-shell/diag/trace';
import type { MenuSettings } from '@open-northland/client-shell/settings/store';
import { createSystemModal } from '@open-northland/client-shell/system/modal';
import { createSystemSettings } from '@open-northland/client-shell/system/settings';
import { messages } from '@open-northland/i18n';
import { createSystemConfirm, type SystemConfirmCopy } from '@open-northland/ui/confirm';
import { GLYPH } from '@open-northland/ui/icons';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import type { HudPlane } from '@open-northland/ui/root';
import { createHudWindow } from '@open-northland/ui/window';
import type { GameSettingsRuntime } from '../../../view/runtime/game-settings.js';
import type { SaveLoadSession } from '../../../view/runtime/save-load/index.js';
import type { RulesReadout } from '../../match-rules/model.js';
import { type ReplayOffer, replayQuestion } from '../match-result.js';
import type { MenuPageView } from '../save-window/frame.js';
import { createLoadWindow } from '../save-window/load-window.js';
import { createSaveWindow } from '../save-window/save-window.js';
import { createRulesPage, decorateRulesEntry } from './rules.js';

export type SystemMenuPage = 'save' | 'load';
/** The menu's tip chip stands over its modal backdrop. */
const SYSTEM_TIP_Z_INDEX = 2001;
/** The line under the return to the editor that says the match's progress is not kept. */
const EDITOR_HINT_ID = 'on-system-menu-editor-hint';
export interface SystemMenu {
  toggle(): void;
  close(): void;
  /** `onClosed` runs once when the menu next closes, unless it is disposed first. */
  openPage(page: SystemMenuPage, onClosed?: () => void): void;
  isOpen(): boolean;
  dispose(): void;
}
export interface SystemMenuDeps {
  readonly onQuit: () => void;
  /** Absent where a fresh boot cannot replay the world. */
  readonly restart?: ReplayOffer;
  /** Leaves the match for the editor it was started from; absent for every other match. */
  readonly returnToEditor?: () => void;
  readonly saveLoad: SaveLoadSession;
  readonly settings: GameSettingsRuntime;
  readonly hud: Pick<HudPlane, 'element' | 'currentScale'>;
  readonly setCameraSuspended: (suspended: boolean) => void;
  readonly canLoad?: boolean;
  /** False for a session no save may leave; the menu then offers neither page. */
  readonly canSave?: boolean;
  /** A session whose way out has its own cost, in place of the plain one. */
  readonly wayOut?: WayOut;
  readonly pauseStopsClock?: boolean;
  readonly onNetwork?: () => void;
  /** Giving a shared match up, offered beside leaving while the seat may still do so. */
  readonly surrender?: { available(): boolean; start(): void };
  /** The settings page closed, with the settings it opened on and the ones it leaves. */
  readonly onSettingsLeft?: (opened: MenuSettings, closed: MenuSettings) => void;
  /** The rules the match plays by, read-only; absent for a world no lobby set up, such as a scene. */
  readonly rules?: RulesReadout;
}

export interface WayOut {
  /** Read each time the menu opens. */
  readonly label: () => string;
  /** What leaving now comes to; null when it costs nothing. */
  readonly ask: () => SystemConfirmCopy | null;
  readonly go: () => void;
}

/** Owns the menu's pause and keyboard across its root and its settings, save and load pages. */
export function createSystemMenu(deps: SystemMenuDeps): SystemMenu {
  const scope = new AbortController();
  const copy = messages().hud;
  const text = copy.systemMenuDetails;
  const modal = createSystemModal({
    hud: deps.hud,
    panel: () => activePanel,
    escape() {
      if (confirm.isOpen()) confirm.cancel();
      else if (activePanel !== frame.element) showMenu();
      else hide();
    },
    dismiss: () => hide(),
    resized: () => settingsPanel.refresh(),
    signal: scope.signal,
  });
  const { plane } = modal;
  const frame = createHudWindow(plane.element, {
    title: copy.systemMenu,
    subtitle: deps.pauseStopsClock === false ? text.multiplayer : text.paused,
    closeLabel: text.resume,
    width: 300,
    compact: true,
  });
  frame.element.querySelector('.on-window__close')?.remove();
  frame.element.classList.add('on-system-dialog', 'on-system-menu');
  frame.element.setAttribute('role', 'dialog');
  frame.element.setAttribute('aria-modal', 'true');
  const confirm = createSystemConfirm(plane.element);
  let returnFocus: HTMLButtonElement | null = null;
  let activePanel: HTMLElement = frame.element;
  let onClosed: (() => void) | null = null;
  const pages: MenuPageView[] = [];
  const hidePanels = (): void => {
    tips.hide();
    for (const page of pages) page.close();
  };
  const showMenu = (): void => {
    hidePanels();
    frame.open();
    activePanel = frame.element;
    (returnFocus ?? resume).focus();
  };
  const hide = (): void => {
    if (!modal.isOpen()) return;
    confirm.cancel();
    hidePanels();
    deps.setCameraSuspended(false);
    deps.saveLoad.releaseForcedPause();
    modal.close();
    const closed = onClosed;
    onClosed = null;
    closed?.();
  };
  const pageDeps = {
    plane: plane.element,
    saveLoad: deps.saveLoad,
    confirm: confirm.open,
    signal: scope.signal,
    onBack: showMenu,
    onClose: hide,
  };
  const savePanel = createSaveWindow({ ...pageDeps, settings: deps.settings });
  const loadPanel = createLoadWindow(pageDeps);
  const settingsPanel = createSystemSettings({
    plane: plane.element,
    settings: deps.settings,
    signal: scope.signal,
    onBack: showMenu,
    onClose: hide,
    confirmRestore: () => {
      const copy = messages();
      return confirm.open({
        title: copy.hud.systemMenuDetails.restoreTitle,
        message: copy.hud.systemMenuDetails.restoreMessage,
        cancel: copy.hud.systemMenuDetails.cancel,
        confirm: copy.mainMenu.settings.restoreDefaults,
      });
    },
    ...(deps.onSettingsLeft !== undefined ? { onLeave: deps.onSettingsLeft } : {}),
  });
  pages.push(savePanel, loadPanel, settingsPanel);
  const rulesPanel =
    deps.rules === undefined
      ? null
      : createRulesPage({
          plane: plane.element,
          view: deps.rules,
          signal: scope.signal,
          onBack: showMenu,
          onClose: hide,
        });
  if (rulesPanel !== null) pages.push(rulesPanel);
  // One tip chip for every page of the menu; the modal's plane holds them all.
  const chip = createTooltip({ zIndex: SYSTEM_TIP_Z_INDEX });
  const tips = attachTipLayer(plane.element, chip);
  scope.signal.addEventListener(
    'abort',
    () => {
      tips.dispose();
      chip.destroy();
    },
    { once: true },
  );
  const showPanel = (page: MenuPageView, trigger: HTMLButtonElement): void => {
    returnFocus = trigger;
    frame.close();
    hidePanels();
    activePanel = page.el;
    page.open();
  };
  const button = (label: string, glyph: string, action: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'on-button on-system-menu__action';
    button.innerHTML = glyph;
    const name = document.createElement('span');
    name.textContent = label;
    button.append(name);
    button.addEventListener('click', action);
    return button;
  };
  const resume = button(text.resume, GLYPH.next, hide);
  resume.classList.add('on-button--primary', 'on-system-menu__resume');
  const esc = document.createElement('kbd');
  esc.textContent = 'Esc';
  resume.append(esc);
  const save = button(copy.saveGame, GLYPH.papers, () => showPanel(savePanel, save));
  const load = button(copy.loadGame, GLYPH.book, () => showPanel(loadPanel, load));
  const settings = button(messages().mainMenu.items.settings, GLYPH.wheel, () =>
    showPanel(settingsPanel, settings),
  );
  const rulesEntry = (page: MenuPageView, view: RulesReadout): HTMLButtonElement => {
    const entry = button(text.matchRules, GLYPH.scales, () => showPanel(page, entry));
    decorateRulesEntry(entry, view);
    return entry;
  };
  const rules = rulesPanel === null || deps.rules === undefined ? null : rulesEntry(rulesPanel, deps.rules);
  /** Asked again when the cost moved while the question stood, so nobody agrees to another one. */
  const takeWayOut = async ({ ask, go }: WayOut): Promise<void> => {
    for (let question = ask(); question !== null; ) {
      if (!(await confirm.open(question)) || scope.signal.aborted) return;
      const now = ask();
      if (now?.message === question.message) break;
      question = now;
    }
    hide();
    go();
  };
  const quit = button(text.leaveGame, GLYPH.exit, () => {
    if (deps.wayOut !== undefined) {
      void takeWayOut(deps.wayOut);
      return;
    }
    void confirm
      .open({
        title: text.leaveGame,
        message: copy.quitConfirm,
        cancel: text.cancel,
        confirm: copy.quitConfirmYes,
      })
      .then((confirmed) => {
        if (confirmed && !scope.signal.aborted) deps.onQuit();
      });
  });
  quit.classList.add('on-system-menu__quit');
  const giveUp = deps.surrender;
  const surrender =
    giveUp === undefined
      ? null
      : button(text.surrender, GLYPH.banner, () => {
          void confirm
            .open({
              title: text.surrender,
              message: text.surrenderConfirm,
              cancel: text.cancel,
              confirm: text.surrender,
            })
            .then((confirmed) => {
              if (!confirmed || scope.signal.aborted) return;
              // A verdict that landed while the menu stood open leaves nothing to give up.
              hide();
              giveUp.start();
            });
        });
  surrender?.classList.add('on-system-menu__quit');
  const exits = document.createElement('div');
  exits.className = 'on-system-menu__exits';
  if (surrender !== null) exits.append(surrender);
  exits.append(quit);
  const offer = deps.restart;
  const restart =
    offer === undefined
      ? null
      : button(text.restartMap, GLYPH.replay, () => {
          void confirm
            .open({
              title: text.restartMap,
              message: replayQuestion(offer),
              cancel: text.cancel,
              confirm: text.restartMap,
            })
            .then((confirmed) => {
              if (confirmed && !scope.signal.aborted) offer.start();
            });
        });
  const saves = document.createElement('div');
  saves.className = 'on-system-menu__saves';
  if (deps.canSave !== false) saves.append(save);
  if (deps.canLoad !== false) saves.append(load);
  const support = document.createElement('details');
  support.className = 'on-system-menu__support';
  const summary = document.createElement('summary');
  summary.textContent = text.support;
  support.append(
    summary,
    button(messages().bugReport.titles.manual, GLYPH.pen, openBugReportForm),
    button(copy.downloadDiagnostics, GLYPH.scroll, () => void downloadDiagnosticsBundle()),
  );
  if (isTraceRecording()) support.append(button(copy.downloadTrace, GLYPH.scroll, downloadTraceFile));
  frame.body.append(
    resume,
    ...(saves.childElementCount === 0 ? [] : [saves]),
    settings,
    ...(rules === null ? [] : [rules]),
  );
  const onNetwork = deps.onNetwork;
  if (onNetwork !== undefined)
    frame.body.append(
      button(copy.network.title, GLYPH.people, () => {
        hide();
        onNetwork();
      }),
    );
  if (restart !== null) frame.body.append(restart);
  const toEditor = deps.returnToEditor;
  if (toEditor !== undefined) {
    // The menu stays open, and the match held, until the editor takes the page over.
    const back = button(text.backToEditor, GLYPH.pen, toEditor);
    const hint = document.createElement('p');
    hint.className = 'on-system-menu__hint';
    hint.id = EDITOR_HINT_ID;
    hint.textContent = text.backToEditorHint;
    back.setAttribute('aria-describedby', EDITOR_HINT_ID);
    frame.body.append(back, hint);
  }
  frame.body.append(exits, support);
  hidePanels();
  const show = (): void => {
    modal.open();
    deps.saveLoad.forcePause();
    deps.setCameraSuspended(true);
    if (surrender !== null) surrender.hidden = giveUp?.available() !== true;
    const quitName = quit.querySelector('span');
    if (deps.wayOut !== undefined && quitName !== null) quitName.textContent = deps.wayOut.label();
    returnFocus = null;
    showMenu();
  };
  return {
    isOpen: () => modal.isOpen(),
    toggle(): void {
      if (modal.isOpen()) hide();
      else show();
    },
    close: hide,
    openPage(page, closed): void {
      if ((page === 'load' ? deps.canLoad : deps.canSave) === false) return;
      if (!modal.isOpen()) show();
      if (closed !== undefined) onClosed = closed;
      showPanel(page === 'save' ? savePanel : loadPanel, page === 'save' ? save : load);
    },
    dispose(): void {
      onClosed = null;
      hide();
      scope.abort();
      modal.dispose();
    },
  };
}
