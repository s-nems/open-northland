import { messages } from '../../../i18n/index.js';
import { CLIPBOARD_DONE_SHOWN_MS, writeClipboard } from '../../../view/clipboard.js';
import type { RulesReadout } from '../../match-rules/model.js';
import { GLYPH } from '../icons.js';
import { button, element, setTip } from '../parts/dom.js';
import type { MenuPageView } from '../save-window/frame.js';
import { createHudWindow } from '../window.js';

/** The design width of the rules page, two columns of groups. */
const RULES_PAGE_WIDTH = 640;

/** The game menu's entry to the rules: their state at a glance, the changed rules one a line in its tip. */
export function decorateRulesEntry(entry: HTMLButtonElement, view: RulesReadout): void {
  entry.classList.add('on-system-menu__rules');
  entry.classList.toggle('is-changed', view.changes.length > 0);
  entry.setAttribute('aria-haspopup', 'dialog');
  entry.append(element('span', 'on-system-menu__state'));
  entry.lastElementChild?.append(view.state);
  setTip(entry, view.changes.join('\n'));
}

/**
 * The match's rules, read-only, under the lobby's group names: each rule with its value, a changed one
 * marked, one that plays no part dimmed, its detail in the tip. Copy shares them as the lobby's Copy
 * does, where the lobby offered it.
 */
export function createRulesPage(opts: {
  readonly plane: HTMLElement;
  readonly view: RulesReadout;
  readonly signal: AbortSignal;
  readonly onBack: () => void;
  readonly onClose: () => void;
}): MenuPageView {
  const copy = messages();
  const presets = copy.mainMenu.lobby.presets;
  const { view } = opts;
  const frame = createHudWindow(opts.plane, {
    title: copy.hud.systemMenuDetails.matchRules,
    subtitle: view.state,
    closeLabel: copy.hud.systemMenuDetails.resume,
    width: RULES_PAGE_WIDTH,
    compact: true,
  });
  frame.element.classList.add('on-system-dialog', 'on-system-rules');
  frame.element.setAttribute('role', 'dialog');
  frame.element.setAttribute('aria-modal', 'true');
  frame.onDismiss(opts.onClose);

  const groups = element('div', 'on-rules__groups');
  for (const group of view.groups) {
    const section = element('section', 'on-rules__group');
    const title = element('h3', 'on-section');
    title.textContent = group.title;
    section.append(title);
    for (const reading of group.readings) {
      const row = element('div', 'on-ledger on-rules__row');
      row.classList.toggle('is-changed', reading.changed);
      row.classList.toggle('is-inactive', reading.inactive);
      row.dataset.rule = reading.rule;
      const label = element('span', '');
      label.textContent = reading.label;
      const value = element('b', '');
      value.textContent = reading.value;
      row.append(label, value);
      if (reading.detail !== undefined) setTip(row, reading.detail);
      section.append(row);
    }
    groups.append(section);
  }

  const back = button('on-button on-rules__back', GLYPH.back);
  back.append(element('span', ''));
  back.lastElementChild?.append(copy.hud.systemMenuDetails.back);
  back.addEventListener('click', opts.onBack, { signal: opts.signal });
  const footer = element('div', 'on-rules__footer');
  footer.append(back);
  const shared = view.shared;
  let field: HTMLInputElement | null = null;
  if (shared !== null) {
    const share = button('on-button on-rules__copy', GLYPH.copy);
    share.setAttribute('aria-label', presets.copy);
    setTip(share, presets.copyTip);
    // Where the page cannot reach the clipboard, the text stands selected for a copy by hand.
    const byHand = element('input', 'on-rules__text');
    byHand.type = 'text';
    byHand.readOnly = true;
    byHand.hidden = true;
    byHand.value = shared;
    byHand.setAttribute('aria-label', presets.textLabel);
    byHand.title = presets.copyByHand;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const copied = (): void => {
      clearTimeout(timer);
      share.classList.add('is-done');
      share.innerHTML = GLYPH.check;
      setTip(share, presets.copied);
      timer = setTimeout(() => {
        share.classList.remove('is-done');
        share.innerHTML = GLYPH.copy;
        setTip(share, presets.copyTip);
      }, CLIPBOARD_DONE_SHOWN_MS);
    };
    share.addEventListener(
      'click',
      () => {
        void writeClipboard(shared).then((written) => {
          if (opts.signal.aborted) return;
          if (written) copied();
          else {
            byHand.hidden = false;
            byHand.focus();
            byHand.select();
          }
        });
      },
      { signal: opts.signal },
    );
    opts.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    footer.append(byHand, share);
    field = byHand;
  }
  frame.body.append(groups, footer);

  return {
    el: frame.element,
    open(): void {
      if (field !== null) field.hidden = true;
      frame.open();
      back.focus();
    },
    close: frame.close,
  };
}
