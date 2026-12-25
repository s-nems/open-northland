import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { type AccountWindow, focusStep, headButton, type Step } from './window.js';

export interface AccountPanel extends AccountWindow {
  readonly element: HTMLElement;
  /** Goes a step back, as Esc does; false on the first one. */
  stepBack(): boolean;
  /** Puts the keyboard where the step wants it. */
  focus(): void;
  dispose(): void;
}

export interface AccountPanelParts {
  /** Stands between the title and the step. */
  readonly notice: HTMLElement;
  /** Stands under every first step. */
  readonly foot: HTMLElement;
  /** Runs each time a step is done with the panel, which may be shown again. */
  readonly closed: () => void;
}

/** The steps of an account window as a part of the page, for a place where nothing goes on without an account. */
export function accountPanel({ notice, foot, closed }: AccountPanelParts): AccountPanel {
  const element = node('section', 'account-window is-panel');
  const title = node('h2', 'account-window__title');
  title.id = 'account-panel-title';
  element.setAttribute('aria-labelledby', title.id);
  const back = headButton('←', messages().account.back);
  const head = node('header', 'account-window__head');
  head.append(back, title);
  const body = node('div', 'account-window__body');
  element.append(head, notice, body, foot);

  let current: Step | null = null;
  let held = 0;
  const leave = (): boolean => {
    if (typeof current?.leave !== 'function') return false;
    if (held === 0) current.leave();
    return true;
  };
  back.addEventListener('click', leave);
  const end = (): boolean => {
    if (current === null) return false;
    current.dispose?.();
    current = null;
    body.replaceChildren();
    return true;
  };
  return {
    element,
    stepBack: leave,
    focus: () => current !== null && focusStep(current, body),
    show(step) {
      // The keyboard goes from step to step, and is not taken from the rest of the page by the first one.
      const follows = body.contains(document.activeElement) || document.activeElement === back;
      if (current !== step) current?.dispose?.();
      const first = current === null;
      current = step;
      element.classList.toggle('is-columns', step.columns === true);
      title.textContent = step.title;
      back.hidden = typeof step.leave !== 'function';
      foot.hidden = !back.hidden;
      body.replaceChildren(...step.body);
      if (follows || first || document.activeElement === document.body) focusStep(step, body);
    },
    close() {
      if (end()) closed();
    },
    async hold(work) {
      held++;
      element.setAttribute('aria-busy', 'true');
      try {
        return await work;
      } finally {
        held--;
        if (held === 0) element.removeAttribute('aria-busy');
      }
    },
    dispose: end,
  };
}
