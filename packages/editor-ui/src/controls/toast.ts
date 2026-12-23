import { button, element, write } from '@open-northland/ui/parts/dom';
import './toast.css';

/** How long a toast stands, in ms, and one that carries actions.
 *  Editor design values. */
export const TOAST_MS = 4200;
const ACTION_TOAST_MS = 7000;
/** The room kept between a control moved clear of a toast and the toast, in px: an editor design
 *  value. */
const CLEARANCE_PX = 8;

/** An action a toast carries: „Cofnij” or „Przywróć”, and beside „Cofnij” after a player's deletion the
 *  way to the rules it left to fill in. */
export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
  /** It undoes the map's newest step, the one the toast tells of, so it leaves once that is another. */
  readonly undoesStep?: true;
}
/** One action of a toast, or several in their order. */
export type ToastActions = ToastAction | readonly ToastAction[];

/** A passing note at the bottom centre of the window, above the status bar; a new one replaces the
 *  old, so only one ever shows. Any other way to another place is the trail's. */
export interface Toasts {
  /** Shows a toast; the function returned takes it down while it still shows. */
  show(text: string, actions?: ToastActions): () => void;
  /** The map's history moved: an action that would undo another step than the toast's leaves it. */
  stepped(): void;
  /** Scrolls the box `target` scrolls in so the target stands above the toast showing now, where
   *  the toast covers it. */
  keepClear(target: Element): void;
  dispose(): void;
}

/** The nearest box above `target` that scrolls its content up and down. */
function scrollingBox(target: Element): HTMLElement | null {
  for (let box = target.parentElement; box !== null; box = box.parentElement) {
    const { overflowY } = getComputedStyle(box);
    if ((overflowY === 'auto' || overflowY === 'scroll') && box.scrollHeight > box.clientHeight) return box;
  }
  return null;
}

/** The toasts of `parent`; `state` names the state the open map's history stands at, for toasts that
 *  tell of its steps. */
export function createToasts(parent: HTMLElement, state?: () => object): Toasts {
  const area = element('div', 'editor-toasts');
  area.setAttribute('role', 'status');
  area.setAttribute('aria-live', 'polite');
  parent.append(area);
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The controls of the toast showing that undo a step, and the state the history stood at with it. */
  let undoing: { readonly controls: readonly HTMLElement[]; readonly at: object | undefined } | null = null;
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    undoing = null;
    area.replaceChildren();
  };
  const stepped = (): void => {
    if (undoing === null || undoing.at === state?.()) return;
    for (const control of undoing.controls) control.remove();
    undoing = null;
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
      const controls: HTMLElement[] = [];
      for (const action of listed) {
        const control = button('editor-toast__action');
        write(control, action.label);
        control.addEventListener('click', () => {
          // A step made since the last look at the history takes the press's control away first.
          stepped();
          if (!control.isConnected) return;
          clear();
          action.run();
        });
        if (action.undoesStep === true) controls.push(control);
        toast.append(control);
      }
      undoing = { controls, at: state?.() };
      area.append(toast);
      timer = setTimeout(clear, listed.length === 0 ? TOAST_MS : ACTION_TOAST_MS);
      return () => {
        if (toast.isConnected) clear();
      };
    },
    stepped,
    keepClear(target) {
      const toast = area.firstElementChild;
      if (toast === null) return;
      const cover = toast.getBoundingClientRect();
      const at = target.getBoundingClientRect();
      const covered =
        at.left < cover.right && cover.left < at.right && at.top < cover.bottom && cover.top < at.bottom;
      const box = covered ? scrollingBox(target) : null;
      if (box !== null) box.scrollTop += at.bottom - cover.top + CLEARANCE_PX;
    },
    dispose() {
      clear();
      area.remove();
    },
  };
}
