import { button, element, write } from '../../../hud/dom/parts/dom.js';

/** How long a toast stands (UI.md "Toasts and the trail"), in ms, and one that carries an action.
 *  Editor design values. */
const TOAST_MS = 4200;
const ACTION_TOAST_MS = 7000;

/** The one action a toast may carry: „Cofnij” or „Przywróć”. */
export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

/** A passing note at the bottom centre of the window, above the status bar; a new one replaces the
 *  old, so only one ever shows. It never carries a way to another place: that is the trail's. */
export interface Toasts {
  /** Shows a toast; the function returned takes it down while it still shows. */
  show(text: string, action?: ToastAction): () => void;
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
    show(text, action) {
      clear();
      const toast = element('div', 'editor-toast');
      const words = element('span', '');
      write(words, text);
      toast.append(words);
      if (action !== undefined) {
        const control = button('editor-toast__action');
        write(control, action.label);
        control.addEventListener('click', () => {
          clear();
          action.run();
        });
        toast.append(control);
      }
      area.append(toast);
      timer = setTimeout(clear, action === undefined ? TOAST_MS : ACTION_TOAST_MS);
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
