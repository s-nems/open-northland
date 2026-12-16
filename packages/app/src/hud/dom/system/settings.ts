import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { createHudWindow } from '@open-northland/ui/window';
import {
  createSettingsPage,
  initialSettingsMemory,
  type SettingsPageStore,
  type SettingsSubset,
} from '../../../view/settings/page.js';
import type { MenuSettings } from '../../../view/settings/store.js';

export function createSystemSettings(opts: {
  readonly plane: HTMLElement;
  readonly settings: SettingsPageStore;
  readonly signal: AbortSignal;
  readonly onBack: () => void;
  readonly onClose: () => void;
  readonly confirmRestore: () => Promise<boolean>;
  /** The page closed, whichever way, with the settings it opened on and the ones it leaves. */
  readonly onLeave?: (opened: MenuSettings, closed: MenuSettings) => void;
  /** The close medallion's and the back button's words where the page leads elsewhere than a match:
   *  „Powrót do gry” and „Menu gry” otherwise. */
  readonly labels?: { readonly close: string; readonly back: string };
  /** What the page leaves out outside a match. */
  readonly subset?: SettingsSubset;
}) {
  const copy = messages();
  const frame = createHudWindow(opts.plane, {
    title: copy.mainMenu.screenTitles.settings,
    closeLabel: opts.labels?.close ?? copy.hud.systemMenuDetails.resume,
    width: 720,
    compact: true,
  });
  frame.element.classList.add('on-system-dialog', 'on-system-settings');
  frame.element.style.removeProperty('width');
  frame.element.setAttribute('role', 'dialog');
  frame.element.setAttribute('aria-modal', 'true');
  frame.onDismiss(opts.onClose);
  const memory = initialSettingsMemory();
  let openedOn: MenuSettings | null = null;
  const page = createSettingsPage({
    settings: opts.settings,
    memory,
    signal: opts.signal,
    visible: frame.isOpen,
    hud: true,
    confirmRestore: opts.confirmRestore,
    ...(opts.subset !== undefined ? { subset: opts.subset } : {}),
  });
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'on-button on-settings__back';
  back.innerHTML = GLYPH.back;
  const label = document.createElement('span');
  label.textContent = opts.labels?.back ?? copy.hud.systemMenuDetails.back;
  back.append(label);
  back.addEventListener('click', opts.onBack);
  frame.body.append(page.el, back);
  const chip = createTooltip({ zIndex: 2001 });
  const tips = attachTipLayer(frame.element, chip);
  page.el.addEventListener('click', tips.hide, { signal: opts.signal });
  page.el.addEventListener('scroll', tips.hide, { capture: true, signal: opts.signal });
  opts.signal.addEventListener(
    'abort',
    () => {
      tips.dispose();
      chip.destroy();
    },
    { once: true },
  );
  return {
    el: frame.element,
    open(): void {
      tips.hide();
      openedOn = opts.settings.current();
      page.render();
      frame.open();
      page.el.querySelector<HTMLElement>('.is-active')?.focus();
    },
    refresh(): void {
      if (frame.isOpen() && memory.tab === 'graphics') {
        tips.hide();
        page.render();
      }
    },
    close(): void {
      tips.hide();
      page.suspend();
      frame.close();
      if (openedOn === null) return;
      const opened = openedOn;
      openedOn = null;
      opts.onLeave?.(opened, opts.settings.current());
    },
  };
}
