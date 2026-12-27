import { node } from '../dom.js';
import { type AccountWindow, stepFrame } from './window.js';

interface AccountPanel extends AccountWindow {
  readonly element: HTMLElement;
  /** Goes a step back, as Esc does; false on the first one. */
  stepBack(): boolean;
  /** Takes back its parts that stood elsewhere meanwhile, each to its place. */
  assemble(): void;
  /** Puts the keyboard where the step wants it. */
  focus(): void;
  dispose(): void;
}

interface AccountPanelParts {
  /** Stands under the title of the first step. */
  readonly lead: HTMLElement;
  /** Stands between the title and the step. */
  readonly notice: HTMLElement;
  /** Stands under every first step. */
  readonly foot: HTMLElement;
  /** Runs each time a step is done with the panel, which may be shown again. */
  readonly closed: () => void;
}

/** The steps of an account window as a part of the page, for a place where nothing goes on without an account. */
export function accountPanel({ lead, notice, foot, closed }: AccountPanelParts): AccountPanel {
  const element = node('section', 'account-window is-panel menu-panel');
  const steps = stepFrame(element, 'account-panel-title');
  const { back, body } = steps;
  const assemble = (): void => element.append(steps.head, lead, notice, body, foot);
  assemble();
  return {
    element,
    assemble,
    stepBack: steps.stepBack,
    focus: steps.focus,
    show(step) {
      // The keyboard goes from step to step and in from what is around the panel, but is not taken from elsewhere.
      const { activeElement } = document;
      const follows =
        body.childElementCount === 0 ||
        body.contains(activeElement) ||
        activeElement === back ||
        activeElement?.contains(element) === true;
      steps.show(step);
      for (const part of [lead, foot]) part.hidden = !back.hidden;
      if (follows || document.activeElement === document.body) steps.focus();
    },
    close() {
      if (steps.end()) closed();
    },
    hold: steps.hold,
    dispose: steps.end,
  };
}
