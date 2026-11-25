import { createHudPlane } from '../../../hud/dom/root.js';
import { createHudWindow } from '../../../hud/dom/window.js';

/** What can take the keyboard in a dialog. */
const FOCUSABLE = 'button, input, select, textarea, [tabindex]';

export interface EditorDialogSpec {
  readonly title: string;
  readonly subtitle?: string;
  /** Design px. */
  readonly width: number;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly closeLabel: string;
  /** After the dialog closed, by its owner, its close medallion or Esc. */
  readonly closed: () => void;
}

/** A modal dialog over the editor, open: its window's body for the owner to fill. */
export interface EditorDialog {
  /** The native dialog, which the owner's keys listen on. */
  readonly element: HTMLDialogElement;
  /** The framed window, which holds the focus when the dialog opens. */
  readonly window: HTMLElement;
  readonly body: HTMLElement;
  close(): void;
}

/**
 * A modal dialog over the editor in a HUD plane of its own, at the editor's scale, centred. It keeps
 * the keyboard inside, Tab going round its controls, and opens with the focus on its window, so no key
 * presses a control in it by accident; Esc and the close medallion close it.
 */
export function openEditorDialog(spec: EditorDialogSpec): EditorDialog {
  const dialog = document.createElement('dialog');
  dialog.className = 'editor-dialog';
  dialog.setAttribute('aria-label', spec.title);
  const plane = createHudPlane(spec.scale);
  plane.element.classList.add('editor');
  dialog.append(plane.element);
  const window = createHudWindow(plane.element, {
    title: spec.title,
    ...(spec.subtitle === undefined ? {} : { subtitle: spec.subtitle }),
    closeLabel: spec.closeLabel,
    width: spec.width,
    compact: true,
  });
  window.element.classList.add('editor-dialog__window');
  window.element.tabIndex = -1;

  let open = true;
  const close = (): void => {
    if (!open) return;
    open = false;
    dialog.close();
  };
  dialog.addEventListener('close', () => {
    open = false;
    dialog.remove();
    spec.closed();
  });
  window.onDismiss(close);
  // Tab walks round the window's controls, never out to the page beneath.
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const stops = [...window.element.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (node) =>
        node.tabIndex >= 0 && !(node instanceof HTMLButtonElement && node.disabled) && node.checkVisibility(),
    );
    const [first] = stops;
    const last = stops.at(-1);
    if (first === undefined || last === undefined) return;
    const at = document.activeElement;
    const wraps = event.shiftKey ? at === first || at === window.element : at === last;
    if (!wraps) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  });
  document.body.append(dialog);
  window.open();
  dialog.showModal();
  window.element.focus();
  return { element: dialog, window: window.element, body: window.body, close };
}
