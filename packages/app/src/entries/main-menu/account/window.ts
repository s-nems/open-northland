import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';

export interface Step {
  readonly title: string;
  readonly body: readonly Node[];
  /** Puts the two parts of the step's form side by side where the page is wide enough. */
  readonly columns?: true;
  /** Takes the keyboard as the step opens; without one its first field does, else its first button. */
  readonly focus?: HTMLElement;
  /** Where Esc and the head's arrow lead: out of the window or a step back. */
  readonly leave: 'close' | (() => void);
  /** Stops what the step started, when another takes its place or the window closes. */
  readonly dispose?: () => void;
}

export interface AccountWindow {
  show(step: Step): void;
  close(): void;
  /** Keeps the window as it is while the server answers, so no answer is lost behind the player's back. */
  hold<T>(work: Promise<T>): Promise<T>;
}

const FIELD = 'input:not([type="hidden"]):not([readonly])';

/** A modal over the menu of `anchor` that shows one step at a time. `closed` runs once, however it closes. */
export function accountWindow(anchor: HTMLElement, wide: boolean, closed: () => void): AccountWindow {
  const copy = messages().account;
  const dialog = node('dialog', wide ? 'account-window is-wide' : 'account-window');
  const title = node('h2', 'account-window__title');
  title.id = 'account-window-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const back = headButton('←', copy.back);
  const exit = headButton('✕', copy.close);
  const head = node('header', 'account-window__head');
  head.append(back, title, exit);
  const body = node('div', 'account-window__body');
  dialog.append(head, body);

  let current: Step | null = null;
  let held = 0;
  const leave = (): void => {
    if (held > 0 || current === null) return;
    if (current.leave === 'close') close();
    else current.leave();
  };
  const close = (): void => {
    if (current === null) return;
    current.dispose?.();
    current = null;
    dialog.close();
    dialog.remove();
    if (trigger?.isConnected) trigger.focus();
    closed();
  };
  back.addEventListener('click', leave);
  exit.addEventListener('click', () => {
    if (held === 0) close();
  });
  dialog.addEventListener('keydown', (event) => {
    // The menu below would take the key as its own.
    event.stopPropagation();
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    leave();
  });
  // A close the browser asks for by other means than the key above.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    leave();
  });

  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  (anchor.closest<HTMLElement>('.main-menu') ?? document.body).append(dialog);
  return {
    show(step) {
      if (current !== step) current?.dispose?.();
      current = step;
      dialog.classList.toggle('is-columns', step.columns === true);
      title.textContent = step.title;
      back.hidden = typeof step.leave !== 'function';
      body.replaceChildren(...step.body);
      body.scrollTop = 0;
      if (!dialog.open) dialog.showModal();
      focusStep(step, body);
    },
    close,
    async hold(work) {
      held++;
      dialog.setAttribute('aria-busy', 'true');
      try {
        return await work;
      } finally {
        held--;
        if (held === 0) dialog.removeAttribute('aria-busy');
      }
    },
  };
}

/** Puts the keyboard where `step`, shown in `body`, wants it. */
export function focusStep(step: Step, body: HTMLElement): void {
  (step.focus ?? body.querySelector<HTMLElement>(FIELD) ?? body.querySelector('button'))?.focus();
}

export function headButton(sign: string, label: string): HTMLButtonElement {
  const button = node('button', 'account-window__head-button', sign);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}
