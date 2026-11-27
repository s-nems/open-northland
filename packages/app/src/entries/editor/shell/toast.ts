import { button, element, write } from '../../../hud/dom/parts/dom.js';

/** How long a toast stands (UI.md "Toasts and the trail"), in ms, and one that carries actions.
 *  Editor design values. */
export const TOAST_MS = 4200;
const ACTION_TOAST_MS = 7000;

/** An action a toast carries: „Cofnij” or „Przywróć”, and beside „Cofnij” after a player's deletion the
 *  way to the rules it left to fill in. */
export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}
/** One action of a toast, or several in their order. */
export type ToastActions = ToastAction | readonly ToastAction[];

/** A passing note at the bottom centre of the window, above the status bar; a new one replaces the
 *  old, so only one ever shows. Any other way to another place is the trail's. */
export interface Toasts {
  /** Shows a toast; the function returned takes it down while it still shows. */
  show(text: string, actions?: ToastActions): () => void;
  dispose(): void;
}

export function createToasts(parent: HTMLElement): Toasts {
  const area = element('div', 'editor-toasts');
  area.setAttribute('role', 'status');
  area.setAttribute('aria-live', 'polite');
  parent.append(area);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    area.replaceChildren();
  };
  return {
    show(text, actions) {
      clear();
      const toast = element('div', 'editor-toast');
      const words = element('span', '');
      write(words, text);
      toast.append(words);
      const listed: readonly ToastAction[] =
        actions === undefined ? [] : 'run' in actions ? [actions] : actions;
      for (const action of listed) {
        const control = button('editor-toast__action');
        write(control, action.label);
        control.addEventListener('click', () => {
          clear();
          action.run();
        });
        toast.append(control);
      }
      area.append(toast);
      timer = setTimeout(clear, listed.length === 0 ? TOAST_MS : ACTION_TOAST_MS);
      return () => {
        if (toast.isConnected) clear();
      };
    },
    dispose() {
      clear();
      area.remove();
    },
  };
}
