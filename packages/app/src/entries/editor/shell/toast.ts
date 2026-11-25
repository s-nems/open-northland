import { element, write } from '../../../hud/dom/parts/dom.js';

/** How long a toast stands (UI.md "Toasts and the trail"), in ms. An editor design value. */
export const TOAST_MS = 4200;

/** A passing note at the bottom centre of the window, above the status bar; a new one replaces the
 *  old, so only one ever shows. It never carries a way to another place: that is the trail's. */
export interface Toasts {
  show(text: string): void;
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
    show(text) {
      clear();
      const toast = element('div', 'editor-toast');
      write(toast, text);
      area.append(toast);
      timer = setTimeout(clear, TOAST_MS);
    },
    dispose() {
      clear();
      area.remove();
    },
  };
}
