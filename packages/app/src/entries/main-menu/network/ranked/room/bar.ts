import { node } from '../../../dom.js';
import { button } from '../../room/controls.js';
import type { BarAction, RoomBar } from './model.js';

const ORDER: readonly BarAction[] = ['retry', 'none', 'skip', 'ready', 'confirm', 'return', 'hall'];

/** The room's last line, always in view: what it waits for, and the one thing to do about it. */
export function actionBar(act: Readonly<Record<BarAction, () => void>>) {
  const root = node('footer', 'network-room__card network-bar');
  const title = node('strong', 'network-bar__title');
  const detail = node('span', 'network-room__muted');
  const words = node('p', 'network-bar__words');
  words.setAttribute('role', 'status');
  words.tabIndex = -1;
  words.append(title, detail);
  const buttons = new Map(ORDER.map((action) => [action, button('', act[action])]));
  root.append(words, ...buttons.values());
  /** To the main button, or to the words while none can be pressed. */
  function focus(): void {
    const open = [...buttons.values()].filter((each) => !each.hidden && !each.disabled);
    (open.at(-1) ?? words).focus();
  }
  return {
    root,
    /** `notice` is news from outside the room, said in place of the title until it is done with. */
    update(bar: RoomBar, notice: { readonly text: string; readonly warns: boolean } | null): void {
      const said =
        notice === null || notice.text === ''
          ? bar
          : { title: notice.text, detail: notice.warns ? bar.title : bar.detail, warns: notice.warns };
      // Set only when they change, for a screen reader would say them again.
      if (title.textContent !== said.title) title.textContent = said.title;
      if (detail.textContent !== said.detail) detail.textContent = said.detail;
      title.classList.toggle('is-warning', said.warns);
      // The second click of a double one on "ready" may come once the vetoes began: it has to meet "confirm",
      // which does nothing yet, and not "none", which is final.
      const ready = buttons.get('ready');
      if (ready?.hidden === false && bar.offers.some(({ action }) => action === 'confirm'))
        buttons.get('confirm')?.style.setProperty('min-width', `${ready.offsetWidth}px`);
      const held = [...buttons.values()].find((each) => each === document.activeElement);
      for (const [action, element] of buttons) {
        const offered = bar.offers.find((each) => each.action === action);
        element.hidden = offered === undefined;
        if (offered === undefined) continue;
        element.textContent = offered.label;
        element.disabled = offered.disabled;
        element.classList.toggle('network-room__button--primary', offered.primary);
      }
      if (held !== undefined && (held.hidden || held.disabled)) focus();
    },
    focus,
    /** Whether the keyboard was on the bar. */
    holds: (element: Element | null): boolean => root.contains(element),
  };
}
