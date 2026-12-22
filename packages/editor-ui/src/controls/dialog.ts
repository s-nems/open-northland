import type { MapModel } from '@open-northland/editor/model';
import { messages } from '@open-northland/i18n';
import { button, element, isDisabled, write } from '@open-northland/ui/parts/dom';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { createHudPlane } from '@open-northland/ui/root';
import { createHudWindow } from '@open-northland/ui/window';
import { LEFT_BUTTON } from './pointer-buttons.js';
import './dialog.css';

/** What can take the keyboard in a dialog. */
const FOCUSABLE = 'button, input, select, textarea, [tabindex]';

/** The editor dialogs shown and not ended. */
const openDialogs = new Set<HTMLDialogElement>();

/** How many editor dialogs are open: one waits for the player, and an edit of the map under it may
 *  close it and drop what the player entered. A dialog taken off the page without its end is not. */
export function openEditorDialogs(): number {
  for (const dialog of openDialogs) if (!dialog.isConnected) openDialogs.delete(dialog);
  return openDialogs.size;
}

/** A button of a dialog's foot: it closes the dialog, then runs. */
export interface DialogAction {
  readonly label: string;
  readonly run: () => void;
}

/** The foot of a dialog that asks: a cancel button, choices, and the primary button last. */
export interface DialogActions {
  /** The label of the button that closes the dialog and does nothing. */
  readonly cancel: string;
  /** Between the cancel button and the primary one, in their order. */
  readonly choices?: readonly DialogAction[];
  readonly primary: DialogAction;
  /** `'cancel'` opens the dialog on the cancel button and lets Enter close it, for a choice that takes
   *  something away; otherwise Enter outside a button presses the primary one. */
  readonly startOn?: 'cancel';
  /** The primary button deletes or replaces what the author made, and wears the red of that. */
  readonly danger?: true;
}

export interface EditorDialogSpec {
  readonly title: string;
  readonly subtitle?: string;
  /** Design px. */
  readonly width: number;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  /** The close medallion's name; „Zamknij” unless said. */
  readonly closeLabel?: string;
  /** The map the dialog tells about: any change of it, as an undo makes, closes the dialog unanswered,
   *  since its words and the edit it asks for were made from the map before. */
  readonly about?: Pick<MapModel, 'listen'>;
  /** After the dialog closed, by its owner, its close medallion or Esc. */
  readonly closed: () => void;
  /** The foot's buttons; without them the owner fills the whole body. */
  readonly actions?: DialogActions;
}

/** A modal dialog over the editor, open: its window's body for the owner to fill. */
export interface EditorDialog {
  /** The native dialog, which the owner's keys listen on. */
  readonly element: HTMLDialogElement;
  /** The framed window, which holds the focus when the dialog opens. */
  readonly window: HTMLElement;
  /** What the owner fills; with `actions`, the part of the body above the foot. */
  readonly body: HTMLElement;
  close(): void;
}

/** An open dialog whose foot its `actions` made. */
export interface AskingDialog extends EditorDialog {
  /** The primary button, for an owner that relabels or holds it while the dialog is open: a held one
   *  (`setDisabled`) keeps the dialog open and does nothing on its press or on Enter. */
  readonly primary: HTMLButtonElement;
}

/**
 * A modal dialog over the editor in a HUD plane of its own, at the editor's scale, centred. It keeps
 * the keyboard inside, Tab going round its controls, and opens with the focus on its window, so no key
 * presses a control in it by accident; Esc, the close medallion and a click beside the window close it.
 * Its owner hears it closed at once, before any later key. With `actions` it owns its foot and Enter.
 */
export function openEditorDialog(spec: EditorDialogSpec & { readonly actions: DialogActions }): AskingDialog;
export function openEditorDialog(spec: EditorDialogSpec): EditorDialog;
export function openEditorDialog(spec: EditorDialogSpec): EditorDialog | AskingDialog {
  const dialog = document.createElement('dialog');
  dialog.className = 'editor-dialog';
  dialog.setAttribute('aria-label', spec.title);
  const plane = createHudPlane(spec.scale);
  plane.element.classList.add('editor');
  dialog.append(plane.element);
  const window = createHudWindow(plane.element, {
    title: spec.title,
    ...(spec.subtitle === undefined ? {} : { subtitle: spec.subtitle }),
    closeLabel: spec.closeLabel ?? messages().hud.shell.close,
    width: spec.width,
    compact: true,
  });
  window.element.classList.add('editor-dialog__window');
  window.element.tabIndex = -1;
  // The dialog shows over the editor's own tips: its controls say why they wait in a chip of its own.
  const chip = createTooltip({ parent: dialog });
  const tips = attachTipLayer(dialog, chip);

  let ended = false;
  /** The dialog's end, once: its owner hears of it before the next key, which the browser's own close
   *  event would only tell a task later. */
  const end = (): void => {
    if (ended) return;
    ended = true;
    stopListening?.();
    openDialogs.delete(dialog);
    tips.dispose();
    chip.destroy();
    dialog.remove();
    spec.closed();
  };
  const close = (): void => {
    if (ended) return;
    dialog.close();
    end();
  };
  const stopListening = spec.about?.listen(close);
  // Esc closes the dialog natively; its close event ends it then.
  dialog.addEventListener('close', end);
  window.onDismiss(close);
  // A press and its release both on the ground around the window close the dialog as Esc does; a drag
  // that began inside, such as a selection of text, does not.
  // The ground is the dialog and its plane themselves: a menu or a tip that opens beside the window is not.
  const outside = (event: MouseEvent): boolean => event.target === dialog || event.target === plane.element;
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = event.button === LEFT_BUTTON && outside(event);
  });
  dialog.addEventListener('click', (event) => {
    if (pressedOutside && outside(event)) close();
    pressedOutside = false;
  });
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
  const show = (body: HTMLElement, start: HTMLElement): EditorDialog => {
    document.body.append(dialog);
    window.open();
    dialog.showModal();
    openDialogs.add(dialog);
    start.focus();
    return { element: dialog, window: window.element, body, close };
  };
  const { actions } = spec;
  if (actions === undefined) return show(window.body, window.element);

  const body = element('div', 'editor-dialog__content');
  const foot = element('div', 'editor-dialog__foot');
  const actionButton = ({ label, run }: DialogAction, primary: boolean): HTMLButtonElement => {
    const action = button(primary ? 'on-button on-button--primary' : 'on-button');
    write(action, label);
    action.addEventListener('click', () => {
      if (isDisabled(action)) return;
      close();
      run();
    });
    return action;
  };
  const cancel = button('on-button');
  write(cancel, actions.cancel);
  cancel.addEventListener('click', close);
  const primary = actionButton(actions.primary, true);
  if (actions.danger === true) primary.classList.add('editor-danger');
  foot.append(cancel, ...(actions.choices ?? []).map((choice) => actionButton(choice, false)), primary);
  window.body.append(body, foot);
  const startsOnCancel = actions.startOn === 'cancel';
  dialog.addEventListener('keydown', (event) => {
    // An input method's Enter takes its candidate.
    if (event.key !== 'Enter' || event.isComposing) return;
    if (event.target instanceof Element && event.target.closest('button') !== null) return;
    event.preventDefault();
    (startsOnCancel ? cancel : primary).click();
  });
  return { ...show(body, startsOnCancel ? cancel : window.element), primary };
}
