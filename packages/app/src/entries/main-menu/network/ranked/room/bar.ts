import { node, textButton } from '../../../dom.js';
import type { BarAction, RoomBar } from './model.js';

const ORDER: readonly BarAction[] = ['retry', 'ready', 'return', 'hall'];

/** The foot of the room's panel, always in view: what the room waits for, and the one thing to do about it. */
export function actionBar(root: HTMLElement, act: Readonly<Record<BarAction, () => void>>) {
  const title = node('strong', 'network-bar__title');
  const detail = node('span', 'network-muted');
  const words = node('p', 'network-bar__words');
  words.setAttribute('role', 'status');
  words.tabIndex = -1;
  words.append(title, detail);
  const buttons = new Map(ORDER.map((action) => [action, textButton('', '', act[action])]));
  root.append(words, ...buttons.values());
  // The second click of a double one would take back what the first one said.
  root.addEventListener(
    'click',
    (event) => {
      if (event.detail > 1) event.stopPropagation();
    },
    { capture: true },
  );
  /** To the main button, or to the words while none can be pressed. */
  function focus(): void {
    const open = [...buttons.values()].filter((each) => !each.hidden && !each.disabled);
    (open.at(-1) ?? words).focus();
  }
  return {
    /** `notice` is news from outside the room, said in place of the title until it is done with. */
    update(bar: RoomBar, notice: { readonly text: string; readonly warns: boolean } | null): void {
      const said =
        notice === null || notice.text === ''
          ? bar
          : { title: notice.text, detail: notice.warns ? bar.title : bar.detail, warns: notice.warns };
      // Set only when they change, for a screen reader would say them again.
      if (title.textContent !== said.title) title.textContent = said.title;
      if (detail.textContent !== said.detail) detail.textContent = said.detail;
      title.classList.toggle('network-warn', said.warns);
      const held = [...buttons.values()].find((each) => each === document.activeElement);
      for (const [action, element] of buttons) {
        const offered = bar.offers.find((each) => each.action === action);
        element.hidden = offered === undefined;
        if (offered === undefined) continue;
        element.textContent = offered.label;
        element.disabled = offered.disabled;
        element.className = offered.primary ? 'main-menu__primary' : 'main-menu__ghost is-large';
      }
      if (held !== undefined && (held.hidden || held.disabled)) focus();
    },
    focus,
    /** Whether the keyboard was on the bar. */
    holds: (element: Element | null): boolean => root.contains(element),
  };
}
