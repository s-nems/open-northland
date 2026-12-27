import { messages } from '@open-northland/i18n';
import { node, onWayBack } from '../dom.js';

export interface Step {
  readonly title: string;
  readonly body: readonly Node[];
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
  const dialog = node('dialog', wide ? 'account-window is-wide' : 'account-window');
  const steps = stepFrame(dialog, 'account-window-title');
  const exit = headButton('✕', messages().account.close);
  steps.head.append(exit);
  dialog.append(steps.head, steps.body);

  const close = (): void => {
    if (!steps.end()) return;
    dialog.close();
    dialog.remove();
    if (trigger?.isConnected) trigger.focus();
    closed();
  };
  const closeUnheld = (): void => {
    if (!steps.held()) close();
  };
  exit.addEventListener('click', closeUnheld);
  onWayBack(dialog, () => {
    if (!steps.stepBack()) closeUnheld();
  });

  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  (anchor.closest<HTMLElement>('.main-menu') ?? document.body).append(dialog);
  return {
    show(step) {
      steps.show(step);
      steps.body.scrollTop = 0;
      if (!dialog.open) dialog.showModal();
      steps.focus();
    },
    close,
    hold: steps.hold,
  };
}

/** What shows the steps in `element`: a head with their title and the way back, and the body of one at a time. */
export function stepFrame(element: HTMLElement, titleId: string) {
  const title = node('h2', 'account-window__title');
  title.id = titleId;
  element.setAttribute('aria-labelledby', titleId);
  const back = headButton('←', messages().account.back);
  const head = node('header', 'account-window__head');
  head.append(back, title);
  const body = node('div', 'account-window__body');

  let current: Step | null = null;
  let held = 0;
  /** Goes a step back, unless the frame is held; false on a step that leads out. */
  const stepBack = (): boolean => {
    if (typeof current?.leave !== 'function') return false;
    if (held === 0) current.leave();
    return true;
  };
  back.addEventListener('click', stepBack);
  return {
    head,
    back,
    body,
    stepBack,
    held: (): boolean => held > 0,
    show(step: Step): void {
      if (current !== step) current?.dispose?.();
      current = step;
      title.textContent = step.title;
      back.hidden = typeof step.leave !== 'function';
      body.replaceChildren(...step.body);
    },
    /** Puts the keyboard where the step wants it. */
    focus(): void {
      if (current === null) return;
      (current.focus ?? body.querySelector<HTMLElement>(FIELD) ?? body.querySelector('button'))?.focus();
    },
    /** Done with the last step; false when that was so already. */
    end(): boolean {
      if (current === null) return false;
      current.dispose?.();
      current = null;
      body.replaceChildren();
      return true;
    },
    async hold<T>(work: Promise<T>): Promise<T> {
      held++;
      element.setAttribute('aria-busy', 'true');
      try {
        return await work;
      } finally {
        held--;
        if (held === 0) element.removeAttribute('aria-busy');
      }
    },
  };
}

function headButton(sign: string, label: string): HTMLButtonElement {
  const button = node('button', 'account-window__head-button', sign);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}
