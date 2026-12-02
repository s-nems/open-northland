import type { ComputerSeat, ScriptDocument } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  addCombined,
  combinedIndex,
  type PlanChange,
  type PlanCondition,
  type PlanRefusal,
  type PlanStep,
  type PlanTask,
  planPick,
  setConditionField,
  setTaskField,
} from '@open-northland/editor/players';
import type { PlanNames, ScriptIndex } from '@open-northland/editor/rules';
import { button, element, write } from '../../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../../../i18n/index.js';
import type { NodeGrid } from '../../../../layers/range.js';
import type { EditorDialog } from '../../../../shell/dialog.js';
import { createPopover, type Popover } from '../../../../shell/popover.js';
import type { ContentChoices } from '../../../rules/addons/choices.js';
import type { GuardedMap, RuleMarks } from '../../../rules/map-marks.js';
import type { RuleReading } from '../../../rules/reading.js';
import '../../../rules/slots/slots.css';
import { NAME_FIELD } from '../rows.js';
import { heldValue } from '../values.js';
import { openPlanWindow } from '../window.js';
import { type Listing, pickNewPlace, slotListing } from './choices.js';
import { typedContent } from './typed.js';

/** A created person's optional tribe and group. */
const TRIBE = 'tribe';
const GROUP = 'group';

/** A slot of a plan's line the author opened. */
export interface PlanSlotTarget {
  readonly list: 'conditions' | 'actions';
  readonly index: number;
  /** The row's kind, which the row found at the index again must have. */
  readonly kind: string;
  readonly field: string;
  readonly anchor: HTMLButtonElement;
  readonly host: HTMLElement;
  /** Whether the optional part the slot fills shows; null for a required slot. */
  readonly optional: { readonly shown: boolean } | null;
  readonly noun: string;
  /** The line's sentence, which a pick's banner names. */
  readonly sentence: string;
  readonly refocus: () => void;
}

export interface PlanSlotDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly choices: ContentChoices;
  readonly frame: () => HTMLElement;
  readonly area: () => HTMLElement;
  readonly scale: () => number;
  /** The plan shown, as the script holds it, or blank. */
  readonly plan: () => ComputerSeat;
  readonly names: () => PlanNames;
  /** Put `plan` in place as step `step` of row `at`, with `made`, the script a thing the row names was
   *  made in first, as one undo step. */
  readonly commit: (plan: ComputerSeat, step: PlanStep, at: number, made?: ScriptDocument) => void;
  /** The words of a refusal of the plan. */
  readonly refusal: (change: PlanRefusal) => string;
  readonly toast: (text: string) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  readonly nodes: NodeGrid;
}

export interface PlanSlots {
  open(target: PlanSlotTarget): void;
  /** A new place picked on the map for what `noun` names in `sentence`, named and made: `made` hears of
   *  its id and the script that holds it; `back` gives the keyboard back either way. */
  pickPlace(
    place: 'area' | 'point',
    noun: string,
    sentence: string,
    made: (id: string, script: ScriptDocument) => void,
    back: () => void,
  ): void;
  close(): void;
  /** The popover or dialog of a slot while one is open, which takes the keys. */
  current(): { close(): void } | null;
  dispose(): void;
}

/** How a slot's popover and window write into the plan. */
export interface PlanSlotEditing {
  /** Commit what `change` makes of the plan, the keyboard back on the slot; a refusal is said in a
   *  toast and keeps the plan. */
  edit(target: PlanSlotTarget, change: (plan: ComputerSeat) => PlanChange, made?: ScriptDocument): void;
  /** `field` of the target's row holding `value`, as a plan change. */
  setField(target: PlanSlotTarget, field: string, value: unknown): (plan: ComputerSeat) => PlanChange;
  /** The target's field takes `value` as one step; a value it holds already is no step. */
  put(target: PlanSlotTarget, value: unknown, made?: ScriptDocument): void;
  /** Close the slot's popover and window. */
  close(): void;
  /** Keep `typed` as the open popover's value, taken when the author leaves it. */
  hold(typed: { changed(): boolean; take(): boolean }): void;
  /** The dialog a slot opened, which takes the keys while it stands; null once it closed. */
  dialog(open: { close(): void } | null): void;
}

/**
 * The plan's slots, over the plan's own table of what each field takes (`planPick`): a list opens in a
 * window over the editor with the Rules stage's list in it, a typed value or a row of words in a popover
 * under the slot, and a new place is picked on the map. Every pick is one undo step and gives the slot
 * back the keyboard; a number past the range the plan offers is taken on a second „Gotowe”.
 */
export function createPlanSlots(deps: PlanSlotDeps): PlanSlots {
  const { words, reading } = deps;
  const slots = words.rules.slots;
  const own = words.players.plan;
  let popover: Popover | null = null;
  /** The window of a slot's list while it is open. */
  let chooser: EditorDialog | null = null;
  let dialog: { close(): void } | null = null;
  /** A typed value of the open popover, taken when the author leaves it. */
  let pending: { changed(): boolean; take(): boolean } | null = null;
  /** Set while the author leaves the popover: an edit made then keeps the keyboard where it went. */
  let leaving = false;
  const closeMenu = (): void => {
    // A popover the author is leaving hands the keyboard back to nobody.
    if (!leaving) popover?.close();
    popover?.dispose();
    popover = null;
    pending = null;
    // Taken first, so the window's close knows it was closed for an edit, which hands the keyboard on.
    const shown = chooser;
    chooser = null;
    shown?.close();
  };

  /** The target's row as the plan holds it now, or null once another row stands at its index. */
  const rowOf = (target: PlanSlotTarget): PlanCondition | PlanTask | null => {
    const plan = deps.plan();
    const row = target.list === 'conditions' ? plan.conditions[target.index] : plan.tasks[target.index];
    return row === undefined || row.kind !== target.kind ? null : row;
  };
  const stepOf = (target: PlanSlotTarget): PlanStep => (target.list === 'conditions' ? 'condition' : 'task');
  /** Commit what `change` makes of the plan, the keyboard back on the slot; a refusal is said in a
   *  toast and keeps the plan. */
  const edit = (
    target: PlanSlotTarget,
    change: (plan: ComputerSeat) => PlanChange,
    made?: ScriptDocument,
  ) => {
    closeMenu();
    if (rowOf(target) === null) return;
    const result = change(deps.plan());
    if ('plan' in result) deps.commit(result.plan, stepOf(target), target.index, made);
    else deps.toast(deps.refusal(result));
    if (!leaving) target.refocus();
  };
  /** `field` of the target's row holding `value`, as a plan change. */
  const setField =
    (target: PlanSlotTarget, field: string, value: unknown) =>
    (plan: ComputerSeat): PlanChange => {
      if (target.list === 'actions') return { plan: setTaskField(plan, target.index, field, value) };
      const joined = combinedIndex(field);
      const row = plan.conditions[target.index];
      if (joined !== null && row?.kind === 'combined' && joined === row.conditions.length) {
        const grown = addCombined(plan, target.index);
        return 'plan' in grown ? { plan: setConditionField(grown.plan, target.index, field, value) } : grown;
      }
      return { plan: setConditionField(plan, target.index, field, value) };
    };
  const put = (target: PlanSlotTarget, value: unknown, made?: ScriptDocument): void => {
    const row = rowOf(target);
    // A value the row holds already, chosen again, is no undo step.
    if (row !== null && heldValue(row, target.field) === value && made === undefined) {
      closeMenu();
      target.refocus();
      return;
    }
    edit(target, setField(target, target.field, value), made);
  };

  const editing: PlanSlotEditing = {
    edit,
    setField,
    put,
    close: closeMenu,
    hold(typed) {
      pending = typed;
    },
    dialog(open) {
      dialog = open;
    },
  };

  /** „Pomiń”: an optional part that shows goes back to its rest, the seat's own tribe or no group. */
  function leaveOut(target: PlanSlotTarget, className: string): HTMLButtonElement {
    const control = button(className);
    write(control, target.field === GROUP ? own.choices.groupNone : slots.leaveOut);
    const rest = target.field === TRIBE ? reading.names.seatTribe(deps.plan().seat) : undefined;
    control.addEventListener('click', () => edit(target, setField(target, target.field, rest)));
    return control;
  }

  /** The window of a slot that picks from a list, over the editor; the keyboard goes back to the slot
   *  once it closes without a pick. */
  function openWindow(target: PlanSlotTarget, shown: Listing): void {
    const left = target.optional?.shown === true ? [leaveOut(target, 'on-button')] : [];
    chooser = openPlanWindow({
      title: formatMessage(own.window.title, { noun: target.noun }),
      subtitle: target.sentence,
      wide: shown.wide,
      list: shown.list,
      // The way out of the list first, the way to make a new choice last.
      buttons: [...left, ...shown.buttons],
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      closed: () => {
        deps.marks.peek(null);
        if (chooser === null) return;
        // Esc or the close medallion: nothing changed, the keyboard goes back to the slot.
        chooser = null;
        target.refocus();
      },
    });
  }

  return {
    open(target) {
      closeMenu();
      const row = rowOf(target);
      if (row === null) return;
      const pick = planPick(row, target.field);
      const listed =
        pick === null || target.field === NAME_FIELD ? null : slotListing(deps, editing, target, row, pick);
      if (listed !== null) {
        openWindow(target, listed);
        return;
      }
      const title = target.noun.charAt(0).toLocaleUpperCase(bcp47Tag()) + target.noun.slice(1);
      const opened = createPopover(deps.frame(), target.anchor, 'editor-slot-menu', title, {
        host: target.host,
        within: deps.area,
        leaving: () => {
          const typed = pending;
          if (typed === null || !typed.changed()) return true;
          leaving = true;
          try {
            return typed.take();
          } finally {
            leaving = false;
          }
        },
        hidden: () => {
          deps.marks.peek(null);
        },
      });
      popover = opened;
      const heading = element('h3', 'on-section');
      write(heading, title);
      opened.body.append(heading, ...typedContent(deps, editing, target, row, pick));
      if (target.optional?.shown === true)
        opened.body.append(leaveOut(target, 'on-button editor-slot-menu__wide'));
      opened.toggle();
      const { body } = opened;
      const chosen = body.querySelector<HTMLElement>('[aria-pressed="true"]');
      chosen?.scrollIntoView({ block: 'nearest' });
      const search = body.querySelector<HTMLInputElement>('input[type="search"]');
      const field =
        search ?? (chosen === null ? body.querySelector<HTMLInputElement>('input[type="text"]') : null);
      if (field === null) chosen?.focus();
      field?.focus();
      field?.select();
    },
    pickPlace: (place, noun, sentence, made, back) =>
      pickNewPlace(deps, editing, place, noun, sentence, made, back),
    close: closeMenu,
    current: () => dialog ?? chooser ?? (popover?.open === true ? popover : null),
    dispose() {
      dialog?.close();
      closeMenu();
    },
  };
}
