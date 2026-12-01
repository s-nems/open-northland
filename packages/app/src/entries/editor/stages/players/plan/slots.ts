import {
  AI_ATTACK_ORDERS,
  type ComputerSeat,
  conditionSlot,
  type ScriptDocument,
  Stance,
  signalSlots,
} from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import { freeLabel } from '@open-northland/editor/model';
import {
  addCombined,
  combinedIndex,
  PLAN_SECONDS,
  type PlanChange,
  type PlanCondition,
  type PlanPick,
  type PlanRefusal,
  type PlanStep,
  type PlanTask,
  planPick,
  removeCombined,
  setCombinedRequire,
  setConditionField,
  setConditionLabel,
  setSignal,
  setTaskField,
  setTaskLabel,
} from '@open-northland/editor/players';
import {
  addPlace,
  addSignal,
  labelTaken,
  type NewPlace,
  type PlanNames,
  planConditionSentence,
  type ScriptIndex,
  sentenceText,
} from '@open-northland/editor/rules';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { createNote } from '../../../shell/note.js';
import { createPopover, type Popover } from '../../../shell/popover.js';
import type { ContentChoices } from '../../rules/addons/choices.js';
import type { GuardedMap, RuleMarks } from '../../rules/map-marks.js';
import { GAP, type RuleReading } from '../../rules/reading.js';
import { type ChoiceEntry, choiceList } from '../../rules/slots/choice-list.js';
import { type SlotChoice, slotChoices } from '../../rules/slots/entries.js';
import { typedValue, wordRow } from '../../rules/slots/inputs.js';
import { type MapPickDeps, pickPlace } from '../../rules/slots/map-picks.js';
import { openNameDialog } from '../../rules/slots/name-dialog.js';
import { refusalText } from '../../rules/things/tab.js';
import '../../rules/slots/slots.css';
import { NAME_FIELD } from './rows.js';
import { heldValue } from './values.js';
import { openPlanWindow } from './window.js';

const ENTER = 'Enter';
/** The ways a combined condition joins its conditions that the author picks; `never` is only read. */
const MODES = ['all', 'any', 'not', 'either'] as const;
/** A created person's optional tribe and group. */
const TRIBE = 'tribe';
const GROUP = 'group';
/** Everything never given a group, which a created person's group leaves out instead. */
const UNTAGGED = 'untagged';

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

/** A slot's list as its window shows it, wide where its rows run long, with the buttons that stand
 *  under it. */
interface Listing {
  readonly list: HTMLElement;
  readonly wide: boolean;
  readonly buttons: readonly HTMLButtonElement[];
}

/**
 * The plan's slots, over the plan's own table of what each field takes (`planPick`): a list opens in a
 * window over the editor with the Rules stage's list in it, a typed value or a row of words in a popover
 * under the slot, and a new place is picked on the map. Every pick is one undo step and gives the slot
 * back the keyboard; a number past the range the plan offers is taken on a second „Gotowe”.
 */
export function createPlanSlots(deps: PlanSlotDeps): PlanSlots {
  const { words, scope, reading } = deps;
  const slots = words.rules.slots;
  const own = words.players.plan;
  const vocabulary = words.rules.vocabulary;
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

  const source = () => ({
    script: scope.script,
    index: deps.index,
    pages: [],
    subMaps: [],
    choices: deps.choices,
    reading,
    words: words.rules,
  });
  /** The window's list of `entries`, picked as `pick` takes them; `wide` where a row reads a sentence
   *  or a seat's long name. */
  const listing = (
    target: PlanSlotTarget,
    entries: readonly SlotChoice[],
    held: unknown,
    options: {
      readonly wide?: boolean;
      readonly peeks?: boolean;
      readonly pick?: (value: unknown) => void;
    } = {},
  ): Listing => {
    const items: ChoiceEntry[] = entries.map((entry) => ({
      label: entry.label,
      ...(entry.detail === undefined ? {} : { detail: entry.detail }),
      ...(entry.swatch === undefined ? {} : { swatch: entry.swatch }),
      chosen: entry.value === held,
      pick: () => (options.pick ?? ((value: unknown) => put(target, value)))(entry.value),
    }));
    const peek =
      options.peeks === true
        ? (at: number | null) => deps.marks.peek(at === null ? null : String(entries[at]?.value))
        : undefined;
    return {
      list: choiceList(items, slots, target.noun, peek),
      wide: options.wide === true,
      buttons: [],
    };
  };
  const conditionEntries = (target: PlanSlotTarget, withFixed: boolean): SlotChoice[] => {
    const plan = deps.plan();
    const names = deps.names();
    const fixed: SlotChoice[] = withFixed
      ? [
          { label: vocabulary.plan.values.always, detail: own.choices.always, value: 'always' },
          { label: vocabulary.plan.values.never, detail: own.choices.never, value: 'never' },
        ]
      : [];
    const signals = signalSlots(scope.script.signals);
    const others = plan.conditions.flatMap((row, at) => {
      const slot = conditionSlot(row, signals);
      if (slot === undefined || (target.list === 'conditions' && at === target.index)) return [];
      return [
        {
          label: names.condition(slot) ?? GAP,
          detail: sentenceText(planConditionSentence(row, plan.seat, reading.context, names), GAP),
          value: slot,
        },
      ];
    });
    return [...fixed, ...others];
  };

  /** The name of a condition or of a task: a line of text, „Gotowe” and „Bez nazwy”; a refused name is
   *  said under it. */
  function nameField(target: PlanSlotTarget, held: unknown): HTMLElement[] {
    const line = element('div', 'editor-slot-menu__entry');
    const input = quietTextField(
      element('input', 'editor-textfield editor-slot-menu__input editor-slot-menu__input--text'),
    );
    input.type = 'text';
    input.value = typeof held === 'string' ? held : '';
    input.setAttribute('aria-label', target.noun);
    const ok = button('on-button on-button--primary');
    write(ok, slots.typed.done);
    line.append(input, ok);
    const refused = createNote();
    const name = (typed: string): boolean => {
      const change =
        target.list === 'conditions'
          ? setConditionLabel(deps.plan(), target.index, typed)
          : setTaskLabel(deps.plan(), target.index, typed);
      if (!('plan' in change)) {
        refused.say(deps.refusal(change));
        return false;
      }
      if (change.plan === deps.plan() || typed.trim() === (typeof held === 'string' ? held : '')) {
        closeMenu();
        target.refocus();
        return true;
      }
      edit(target, () => change);
      return true;
    };
    input.addEventListener('keydown', (event) => {
      if (event.key !== ENTER) return;
      event.preventDefault();
      name(input.value);
    });
    ok.addEventListener('click', () => name(input.value));
    pending = {
      changed: () => input.value !== (typeof held === 'string' ? held : ''),
      take: () => name(input.value),
    };
    const clear = button('on-button editor-slot-menu__wide');
    write(clear, own.name.clear);
    clear.addEventListener('click', () => name(''));
    const note = element('p', 'editor-note');
    write(note, target.list === 'conditions' ? own.name.note : own.name.taskNote);
    return [line, refused.element, clear, note];
  }

  /** A number within the format's bounds, its offered range said; one past it takes a second „Gotowe”. */
  function numberField(target: PlanSlotTarget, held: unknown, pick: Extract<PlanPick, { kind: 'number' }>) {
    const past = createNote();
    let confirmed: number | null = null;
    const attempt = (value: number): boolean => {
      const { offered } = pick;
      if ((value < offered.min || value > offered.max) && confirmed !== value && value !== held) {
        confirmed = value;
        past.say(formatMessage(own.refusals.past, { min: offered.min, max: offered.max, value }));
        return false;
      }
      put(target, value);
      return true;
    };
    const field = typedValue({
      label: target.noun,
      value: typeof held === 'number' ? held : null,
      ...pick.stored,
      clock: false,
      words: slots.typed,
      hint: formatMessage(slots.typed.bounds, { min: pick.offered.min, max: pick.offered.max }),
      done: (value) => {
        attempt(value);
      },
      leave: () => {
        closeMenu();
        target.refocus();
      },
    });
    pending = {
      changed: field.changed,
      take: () => {
        const value = field.read();
        return value !== null && attempt(value);
      },
    };
    return [field.element, past.element];
  }

  /** A time in minutes and seconds, which the field stores in seconds. */
  function timeField(target: PlanSlotTarget, held: unknown): HTMLElement {
    const field = typedValue({
      label: target.noun,
      value: typeof held === 'number' ? held : null,
      ...PLAN_SECONDS,
      clock: true,
      words: slots.typed,
      hint: slots.timeNote,
      done: (value) => put(target, value),
      leave: () => {
        closeMenu();
        target.refocus();
      },
    });
    pending = field;
    return field.element;
  }

  /** A new place of `place` picked on the map for what `noun` names in `sentence`, named and made;
   *  `made` hears of its id and the script that holds it, `back` gives the keyboard back either way. */
  function pickNewPlace(
    place: 'area' | 'point',
    noun: string,
    sentence: string,
    made: (id: string, script: ScriptDocument) => void,
    back: () => void,
  ): void {
    closeMenu();
    const pickDeps: MapPickDeps = {
      words: slots,
      map: deps.map,
      marks: deps.marks,
      nodes: deps.nodes,
      scale: deps.scale,
      closeLabel: messages().hud.shell.close,
      taken: (kind, name) =>
        labelTaken(
          scope.script.places.filter((each) => each.kind === kind),
          name,
        ),
      dialog: (open) => {
        dialog = open;
      },
    };
    const proposed = freeLabel(
      scope.script.places.filter((each) => each.kind === place),
      (number) => formatMessage(slots.proposedPlaces[place], { number }),
    );
    const texts = {
      purpose: formatMessage(slots.banners.place, { slot: noun }),
      detail: formatMessage(slots.bannerTips[place], { sentence }),
      proposed,
    };
    const named = (spot: NewPlace, name: string): void => {
      const added = addPlace(scope.script, spot, name);
      if (added.id === null) {
        deps.toast(refusalText(words, added.refused ?? 'noFreeId'));
        return;
      }
      made(added.id, added.script);
      deps.map.reveal(spot.hx, spot.hy);
    };
    pickPlace(pickDeps, place, texts, named, back);
  }

  /** „Wskaż na mapie nowy obszar”: the slot takes the place picked, named and made, in one step. */
  function pickNew(target: PlanSlotTarget, place: 'area' | 'point'): HTMLButtonElement {
    const control = button('on-button on-button--primary');
    write(control, slots.picks[place]);
    control.addEventListener('click', () =>
      pickNewPlace(
        place,
        target.noun,
        target.sentence,
        (id, script) => edit(target, setField(target, target.field, id), script),
        target.refocus,
      ),
    );
    return control;
  }

  /** „Nowy sygnał”: a signal named in a dialog, made and waited for in one step. */
  function newSignal(target: PlanSlotTarget): HTMLButtonElement {
    const control = button('on-button');
    write(control, own.choices.addSignal);
    control.addEventListener('click', () => {
      closeMenu();
      const { script } = scope;
      dialog = openNameDialog({
        title: slots.newSignal,
        proposed: freeLabel(script.signals, (number) => formatMessage(slots.signalProposed, { number })),
        confirm: slots.addSignal,
        label: slots.nameLabel,
        cancel: slots.cancel,
        taken: (name) => labelTaken(scope.script.signals, name),
        words: { ...slots.typed, taken: slots.taken },
        closeLabel: messages().hud.shell.close,
        scale: deps.scale(),
        named: (name) => {
          const made = addSignal(scope.script, name);
          const { id } = made;
          if (id === null) {
            deps.toast(slots.noFreeSignal);
            return;
          }
          const signals = signalSlots(made.script.signals);
          edit(target, (plan) => setSignal(plan, target.index, id, signals), made.script);
        },
        closed: () => {
          dialog = null;
          target.refocus();
        },
      });
    });
    return control;
  }

  /** The window's list for a slot whose `pick` offers its choices as one, with the buttons under it;
   *  null for a slot that takes a typed value or a row of words. */
  function choices(target: PlanSlotTarget, row: PlanCondition | PlanTask, pick: PlanPick): Listing | null {
    const held = heldValue(row, target.field);
    switch (pick.kind) {
      case 'condition': {
        const shown = listing(target, conditionEntries(target, true), held, { wide: true });
        const joined = combinedIndex(target.field);
        const removes =
          row.kind === 'combined' &&
          (row.require === 'all' || row.require === 'any') &&
          joined !== null &&
          joined < row.conditions.length &&
          row.conditions.length > 1;
        if (!removes) return shown;
        const remove = button('on-button');
        write(remove, own.choices.combinedRemove);
        remove.addEventListener('click', () =>
          edit(target, (plan) => removeCombined(plan, target.index, joined)),
        );
        return { ...shown, buttons: [remove] };
      }
      case 'of':
        return listing(target, conditionEntries(target, false), held, { wide: true });
      case 'seat': {
        const seats = slotChoices({ kind: 'seat', form: null }, source()) ?? [];
        const any = pick.any ? [{ label: vocabulary.plan.values.anyPlayer, value: 'any' }] : [];
        return listing(target, [...any, ...seats], held, { wide: true });
      }
      case 'place': {
        const places = slotChoices({ kind: 'place', place: pick.place, named: null }, source()) ?? [];
        return { ...listing(target, places, held, { peeks: true }), buttons: [pickNew(target, pick.place)] };
      }
      case 'houseType': {
        const any = { label: vocabulary.plan.values.anyHouse, value: 'any' };
        const types = slotChoices({ kind: 'content', content: 'houseType' }, source()) ?? [];
        return listing(target, [any, ...types], held);
      }
      case 'job':
        return listing(target, slotChoices({ kind: 'content', content: 'job' }, source()) ?? [], held);
      case 'tribe':
        return listing(target, slotChoices({ kind: 'tribe' }, source()) ?? [], held);
      case 'group': {
        const people = { kind: 'group', group: 'people', keep: false, noGroup: UNTAGGED } as const;
        const groups = (slotChoices(people, source()) ?? []).filter((entry) => entry.value !== UNTAGGED);
        return listing(target, groups, held);
      }
      case 'signal': {
        // A signal another condition of the plan waits for holds its slot already.
        const waited = new Set(
          deps
            .plan()
            .conditions.flatMap((other, at) =>
              other.kind === 'signalRaised' && at !== target.index ? [other.signal] : [],
            ),
        );
        const signals = scope.script.signals
          .filter((signal) => !waited.has(signal.id))
          .map((signal) => ({
            label: signal.label ?? slots.signalUnnamed,
            detail: formatMessage(slots.slot, { slot: signal.slot }),
            value: signal.id,
          }));
        const known = signalSlots(scope.script.signals);
        const pickSignal = (id: unknown): void => {
          const signal = scope.script.signals.find((each) => each.id === id);
          if (signal !== undefined) edit(target, (plan) => setSignal(plan, target.index, signal.id, known));
        };
        return { ...listing(target, signals, held, { pick: pickSignal }), buttons: [newSignal(target)] };
      }
      case 'stance':
      case 'orders':
      case 'require':
      case 'number':
      case 'time':
        return null;
    }
  }

  /** What the popover holds for a slot of `pick` that takes a typed value or a row of words. */
  function content(
    target: PlanSlotTarget,
    row: PlanCondition | PlanTask,
    pick: PlanPick | null,
  ): HTMLElement[] {
    const held = heldValue(row, target.field);
    if (target.field === NAME_FIELD) return nameField(target, held);
    if (pick === null) return [];
    const words = (choices: readonly { label: string; value: unknown }[]) =>
      wordRow(
        choices.map(({ label, value }) => ({
          label,
          chosen: value === held,
          pick: () => put(target, value),
        })),
        target.noun,
      );
    switch (pick.kind) {
      case 'stance':
        return [words(Stance.options.map((value) => ({ label: reading.names.stance(value), value })))];
      case 'orders': {
        const names = deps.names();
        const label = (value: (typeof AI_ATTACK_ORDERS)[number]): string =>
          value === 'none'
            ? vocabulary.plan.values.ordersNone
            : value === 'flee'
              ? vocabulary.plan.values.ordersFlee
              : names.orders(value);
        return [words(AI_ATTACK_ORDERS.map((value) => ({ label: label(value), value })))];
      }
      case 'require': {
        const shown =
          row.kind === 'combined' && row.require === 'never' ? [...MODES, 'never' as const] : MODES;
        const pickMode = (mode: (typeof shown)[number]) => () =>
          edit(target, (plan) => ({ plan: setCombinedRequire(plan, target.index, mode) }));
        return [
          wordRow(
            shown.map((mode) => ({
              label: vocabulary.plan.require[mode],
              chosen: mode === held,
              pick: pickMode(mode),
            })),
            target.noun,
          ),
        ];
      }
      case 'number':
        return numberField(target, held, pick);
      case 'time':
        return [timeField(target, held)];
      // A list opens in a window of its own.
      case 'condition':
      case 'of':
      case 'seat':
      case 'place':
      case 'houseType':
      case 'job':
      case 'tribe':
      case 'group':
      case 'signal':
        return [];
    }
  }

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
      const listed = pick === null || target.field === NAME_FIELD ? null : choices(target, row, pick);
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
      opened.body.append(heading, ...content(target, row, pick));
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
    pickPlace: pickNewPlace,
    close: closeMenu,
    current: () => dialog ?? chooser ?? (popover?.open === true ? popover : null),
    dispose() {
      dialog?.close();
      closeMenu();
    },
  };
}
