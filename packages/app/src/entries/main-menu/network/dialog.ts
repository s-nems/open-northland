import { messages } from '@open-northland/i18n';
import { dismissOnBackdropClick } from '@open-northland/ui/parts/backdrop-dismiss';
import { node, onWayBack, textButton } from '../dom.js';

interface MenuDialogSpec {
  /** Something on the screen the dialog stands over. */
  readonly anchor: HTMLElement;
  readonly title: string;
  readonly className?: string;
  /** Runs after every way out of it. */
  readonly closed?: () => void;
}

let dialogs = 0;

/** A dialog in the panels of the multiplayer screen: its title, a body that scrolls and the way out. The page under
 *  it takes no input, and the keyboard goes back to where it was. */
export function menuDialog({ anchor, title, className = '', closed }: MenuDialogSpec) {
  const element = node('dialog', `network-dialog menu-panel ${className}`.trimEnd());
  const heading = node('h2', '', title);
  heading.id = `network-dialog-${++dialogs}`;
  element.setAttribute('aria-labelledby', heading.id);
  const head = node('header', 'network-dialog__head');
  const cross = textButton('network-icon-button', '✕', close);
  cross.setAttribute('aria-label', messages().account.close);
  head.append(heading, cross);
  const body = node('div', 'menu-panel__scroll');
  element.append(head, body);
  let prior: Element | null = null;

  function close(): void {
    if (!element.isConnected) return;
    element.close();
    element.remove();
    if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
    closed?.();
  }
  onWayBack(element, close);
  dismissOnBackdropClick([element], close);
  return {
    element,
    heading,
    body,
    get isOpen(): boolean {
      return element.isConnected;
    },
    /** Shows it with the keyboard on its first field. */
    open(): void {
      if (element.isConnected) return;
      prior = document.activeElement;
      (anchor.closest<HTMLElement>('.network-menu') ?? anchor).append(element);
      element.showModal();
      const first = body.querySelector<HTMLElement>('input:not([type="radio"], [type="checkbox"])');
      (
        first ??
        element.querySelector<HTMLElement>('.menu-panel__foot button:not(:disabled)') ??
        cross
      ).focus();
    },
    close,
  };
}
export type MenuDialog = ReturnType<typeof menuDialog>;
