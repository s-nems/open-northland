import { Stance } from '@open-northland/data';
import { AI_ATTACK_ORDERS } from '@open-northland/data/map-format';
import {
  PLAN_SECONDS,
  type PlanCondition,
  type PlanPick,
  type PlanTask,
  setCombinedRequire,
  setConditionLabel,
  setTaskLabel,
} from '@open-northland/editor/players';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createNote } from '../../../../shell/note.js';
import { typedValue, wordRow } from '../../../rules/slots/inputs.js';
import { NAME_FIELD } from '../rows.js';
import { heldValue } from '../values.js';
import type { PlanSlotDeps, PlanSlotEditing, PlanSlotTarget } from './slots.js';

const ENTER = 'Enter';
/** The ways a combined condition joins its conditions that the author picks; `never` is only read. */
const MODES = ['all', 'any', 'not', 'either'] as const;

type TypedDeps = Pick<PlanSlotDeps, 'words' | 'reading' | 'shown'>;

/** The name of a condition or of a task: a line of text, „Gotowe” and „Bez nazwy”; a refused name is
 *  said under it. */
function nameField(
  deps: TypedDeps,
  editing: PlanSlotEditing,
  target: PlanSlotTarget,
  held: unknown,
): HTMLElement[] {
  const slots = deps.words.rules.slots;
  const own = deps.words.players.plan;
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
        ? setConditionLabel(deps.shown.plan(), target.index, typed)
        : setTaskLabel(deps.shown.plan(), target.index, typed);
    if (!('plan' in change)) {
      refused.say(deps.shown.refusal(change));
      return false;
    }
    if (change.plan === deps.shown.plan() || typed.trim() === (typeof held === 'string' ? held : '')) {
      editing.close();
      target.refocus();
      return true;
    }
    editing.edit(target, () => change);
    return true;
  };
  input.addEventListener('keydown', (event) => {
    if (event.key !== ENTER) return;
    event.preventDefault();
    name(input.value);
  });
  ok.addEventListener('click', () => name(input.value));
  editing.hold({
    changed: () => input.value !== (typeof held === 'string' ? held : ''),
    take: () => name(input.value),
  });
  const clear = button('on-button editor-slot-menu__wide');
  write(clear, own.name.clear);
  clear.addEventListener('click', () => name(''));
  const note = element('p', 'editor-note');
  write(note, target.list === 'conditions' ? own.name.note : own.name.taskNote);
  return [line, refused.element, clear, note];
}

/** A number within the format's bounds, its offered range said; one past it takes a second „Gotowe”. */
function numberField(
  deps: TypedDeps,
  editing: PlanSlotEditing,
  target: PlanSlotTarget,
  held: unknown,
  pick: Extract<PlanPick, { kind: 'number' }>,
) {
  const slots = deps.words.rules.slots;
  const past = createNote();
  let confirmed: number | null = null;
  const attempt = (value: number): boolean => {
    const { offered } = pick;
    if ((value < offered.min || value > offered.max) && confirmed !== value && value !== held) {
      confirmed = value;
      past.say(
        formatMessage(deps.words.players.plan.refusals.past, { min: offered.min, max: offered.max, value }),
      );
      return false;
    }
    editing.put(target, value);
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
      editing.close();
      target.refocus();
    },
  });
  editing.hold({
    changed: field.changed,
    take: () => {
      const value = field.read();
      return value !== null && attempt(value);
    },
  });
  return [field.element, past.element];
}

/** A time in minutes and seconds, which the field stores in seconds. */
function timeField(
  deps: TypedDeps,
  editing: PlanSlotEditing,
  target: PlanSlotTarget,
  held: unknown,
): HTMLElement {
  const slots = deps.words.rules.slots;
  const field = typedValue({
    label: target.noun,
    value: typeof held === 'number' ? held : null,
    ...PLAN_SECONDS,
    clock: true,
    words: slots.typed,
    hint: slots.timeNote,
    done: (value) => editing.put(target, value),
    leave: () => {
      editing.close();
      target.refocus();
    },
  });
  editing.hold(field);
  return field.element;
}

/** What the popover holds for a slot of `pick` that takes a typed value or a row of words. */
export function typedContent(
  deps: TypedDeps,
  editing: PlanSlotEditing,
  target: PlanSlotTarget,
  row: PlanCondition | PlanTask,
  pick: PlanPick | null,
): HTMLElement[] {
  const { reading } = deps;
  const vocabulary = deps.words.rules.vocabulary;
  const held = heldValue(row, target.field);
  if (target.field === NAME_FIELD) return nameField(deps, editing, target, held);
  if (pick === null) return [];
  const words = (choices: readonly { label: string; value: unknown }[]) =>
    wordRow(
      choices.map(({ label, value }) => ({
        label,
        chosen: value === held,
        pick: () => editing.put(target, value),
      })),
      target.noun,
    );
  switch (pick.kind) {
    case 'stance':
      return [words(Stance.options.map((value) => ({ label: reading.names.stance(value), value })))];
    case 'orders': {
      const names = deps.shown.names();
      const label = (value: (typeof AI_ATTACK_ORDERS)[number]): string =>
        value === 'none'
          ? vocabulary.plan.values.ordersNone
          : value === 'flee'
            ? vocabulary.plan.values.ordersFlee
            : names.orders(value);
      return [words(AI_ATTACK_ORDERS.map((value) => ({ label: label(value), value })))];
    }
    case 'require': {
      const shown = row.kind === 'combined' && row.require === 'never' ? [...MODES, 'never' as const] : MODES;
      const pickMode = (mode: (typeof shown)[number]) => () =>
        editing.edit(target, (plan) => ({ plan: setCombinedRequire(plan, target.index, mode) }));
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
      return numberField(deps, editing, target, held, pick);
    case 'time':
      return [timeField(deps, editing, target, held)];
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
