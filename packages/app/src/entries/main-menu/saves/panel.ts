import type { SaveSlotInfo, SaveStore } from '@open-northland/client-shell/runtime/save-load/store';
import { browserSaveStore } from '@open-northland/client-shell/runtime/save-load/store-browser';
import { formatMessage, messages } from '@open-northland/i18n';
import { element } from '@open-northland/ui/parts/dom';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { createHudPlane } from '@open-northland/ui/root';
import { createSaveBrowser, type SaveBrowser } from '../../../hud/dom/save-window/browser.js';
import { type FlowRunner, flowRunner } from '../../../view/runtime/save-load/flow-runner.js';
import { menuConfirm } from '../confirm.js';
import { menuHudScale } from '../hud-scale.js';
import './saves.css';

export interface MenuSavesPanelOptions {
  /** A tag naming why a listed game cannot play here; null, no tag. */
  readonly unplayableTag?: (slot: SaveSlotInfo) => string | null;
  /** The stored saves this panel offers out of all of them, newest first; all of them when absent. */
  readonly offered?: (slots: readonly SaveSlotInfo[]) => Promise<readonly SaveSlotInfo[]>;
  /** The store the panel lists, reads and deletes through; the save store when absent, so the
   *  replay screen rides the same sheet over its own recordings. */
  readonly store?: SaveStore;
  readonly emptyHint: string;
  readonly onSelect: (slot: SaveSlotInfo | null) => void;
  /** Double click or Enter on a row. */
  readonly onActivate: (slot: SaveSlotInfo) => void;
  /** The offered slots, newest first, each time the list is drawn. */
  readonly onListed?: (slots: readonly SaveSlotInfo[]) => void;
}

export interface MenuSavesPanel {
  readonly element: HTMLElement;
  readonly browser: SaveBrowser;
  readonly store: SaveStore;
  /** The panel's one flow at a time, reporting on its status line. */
  readonly run: FlowRunner;
  /** Aborts when the panel goes, while a flow of its may still run. */
  readonly signal: AbortSignal;
  /** Left of the status line. */
  readonly leading: HTMLElement;
  /** Right of the status line, the primary last. */
  readonly actions: HTMLElement;
  /** List the store again; the list takes the focus unless something in the panel holds it. */
  refresh(): Promise<void>;
  dispose(): void;
}

/** The in-game load window's search, parchment list and footer on a menu screen: the same rows, groups,
 *  thumbnails and keys, over the browser's save store, on a HUD plane scaled as the game's. Deleting asks
 *  in the menu's own dialog. */
export function menuSavesPanel(opts: MenuSavesPanelOptions): MenuSavesPanel {
  const copy = messages().saveList;
  const scope = new AbortController();
  const store = opts.store ?? browserSaveStore();
  const host = element('div', 'main-menu__saves');
  const plane = createHudPlane(menuHudScale());
  window.addEventListener('resize', () => void plane.setUiScale(menuHudScale()), { signal: scope.signal });
  const panel = element('div', 'on-panel on-saves main-menu__saves-panel');
  const body = element('div', 'main-menu__saves-body');
  const status = element('p', 'on-saves__status');
  status.setAttribute('role', 'status');
  const leading = element('div', 'on-saves__leading');
  const actions = element('div', 'on-saves__actions');
  const foot = element('div', 'on-saves__foot');
  foot.append(leading, status, actions);
  panel.append(body, foot);
  plane.element.append(panel);
  host.append(plane.element);

  const run = flowRunner((text) => {
    status.textContent = text ?? '';
  }, copy.actionFailed);
  const browser = createSaveBrowser({
    list: async () => {
      const slots = await store.list();
      return opts.offered === undefined ? slots : opts.offered(slots);
    },
    running: null,
    signal: scope.signal,
    emptyHint: opts.emptyHint,
    onSelect: opts.onSelect,
    onActivate: opts.onActivate,
    ...(opts.unplayableTag === undefined ? {} : { unplayableTag: opts.unplayableTag }),
    onDelete: (slot) =>
      run(async () => {
        const confirmed = await menuConfirm(host, {
          title: copy.del,
          message: formatMessage(copy.deleteConfirm, { name: slot.name }),
          confirm: copy.del,
          cancel: copy.cancel,
        });
        if (!confirmed) return null;
        try {
          await store.remove(slot.id);
        } catch {
          return copy.deleteFailed;
        }
        await refresh();
        return copy.deleted;
      }),
  });
  body.append(browser.search, browser.sheet.el);

  const chip = createTooltip();
  const tips = attachTipLayer(panel, chip);
  async function refresh(): Promise<void> {
    const slots = await browser.refresh();
    if (slots === null) return;
    // A tip shown on a redrawn row would outlive it.
    tips.hide();
    // A deleted row took the focus with it; left on the page, Esc would leave the whole screen.
    if (!panel.contains(document.activeElement) && !browser.sheet.focus())
      foot.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    opts.onListed?.(slots);
  }

  return {
    element: host,
    browser,
    store,
    run,
    signal: scope.signal,
    leading,
    actions,
    refresh,
    dispose() {
      scope.abort();
      tips.dispose();
      chip.destroy();
    },
  };
}
