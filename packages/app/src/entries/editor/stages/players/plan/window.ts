import { element } from '../../../../../hud/dom/parts/dom.js';
import { type EditorDialog, openEditorDialog } from '../../../shell/dialog.js';

/** Design px of a window whose rows read a sentence beside their names, and of one that lists names
 *  alone; a narrower screen keeps the dialog's own margin. Editor design values. */
const WIDE = 760;
const NARROW = 520;

export interface PlanWindowSpec {
  /** What is chosen. */
  readonly title: string;
  /** Where it goes: the plan line it fills, or what the list adds. */
  readonly subtitle: string;
  /** Its rows read a sentence beside their names. */
  readonly wide: boolean;
  /** The list of choices, then the buttons that stand under it. */
  readonly list: HTMLElement;
  readonly buttons: readonly HTMLButtonElement[];
  readonly scale: number;
  readonly closeLabel: string;
  /** After it closed, by a pick, its close medallion or Esc. */
  readonly closed: () => void;
}

/**
 * A choice of the computer plan in a window over the editor: a title that says what is chosen, the
 * line it goes to under it, the list as tall as the screen allows and the buttons under the list. It
 * opens with the search on the keyboard, else the choice the slot holds, which stands in view.
 */
export function openPlanWindow(spec: PlanWindowSpec): EditorDialog {
  const dialog = openEditorDialog({
    title: spec.title,
    subtitle: spec.subtitle,
    width: spec.wide ? WIDE : NARROW,
    scale: spec.scale,
    closeLabel: spec.closeLabel,
    closed: spec.closed,
  });
  dialog.window.classList.add('editor-plan-window');
  dialog.body.append(spec.list);
  if (spec.buttons.length > 0) {
    const foot = element('div', 'editor-dialog__foot');
    foot.append(...spec.buttons);
    dialog.body.append(foot);
  }
  const chosen = spec.list.querySelector<HTMLElement>('[aria-pressed="true"]');
  chosen?.scrollIntoView({ block: 'nearest' });
  const search = spec.list.querySelector<HTMLInputElement>('input[type="search"]');
  (search ?? chosen ?? dialog.body.querySelector<HTMLElement>('button'))?.focus();
  return dialog;
}
