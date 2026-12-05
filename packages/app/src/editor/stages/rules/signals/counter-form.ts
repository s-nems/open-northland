import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import {
  COUNTER_ROLES,
  type CounterRole,
  counterLines,
  goalUses,
  type LabelRefusal,
  type PlanUse,
  rulesNaming,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import { type Counter, type CounterId, idNumber, type RuleId } from '@open-northland/map-format';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { RuleReading } from '../../../reading/reading.js';
import { HOME_ATTRIBUTE, numberControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { createThingHead } from '../things/head.js';
import { createPlanUses, createUsesView } from '../things/uses.js';

/** The role a goal text that prints the counter stands under. */
const SHOWS: CounterRole = 'shows';
/** The focus key of the start value's field. */
const START_KEY = 'counter.start';
/** The start values the field takes: any whole number the format holds. */
const START_BOUNDS = { min: INT32_MIN, max: INT32_MAX } as const;

export interface CounterFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly rename: (id: CounterId, typed: string) => LabelRefusal | null;
  readonly delete: (id: CounterId) => void;
  /** Start counter `id` at `start`. */
  readonly start: (id: CounterId, start: number) => void;
  readonly open: (line: ThingLine) => void;
  /** Open rule `rule` on the Reguły tab, the keyboard on its goal text. */
  readonly openGoal: (rule: RuleId) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  readonly showAll: (counter: Counter) => void;
}

export interface CounterForm {
  readonly element: HTMLElement;
  show(counter: Counter): void;
  focusName(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
}

/**
 * A counter's form: its name and number, what a counter is, the value it starts the map at, the lines
 * of the rules that set it, add to it, compare it and show it, a goal text that shows it among them,
 * each a link, and the computer plans that compare it.
 */
export function createCounterForm(deps: CounterFormDeps): CounterForm {
  const { words, reading, index } = deps;
  const own = words.signals;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let shown: Counter | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
  });
  const lead = element('p', 'editor-note editor-thing__lead');
  write(lead, own.counterLead);
  const startSection = element('section', 'editor-thing__waits');
  const startHeading = element('h4', 'on-section');
  write(startHeading, own.counterStart);
  // One field for every counter shown, so a confirmed value keeps the keyboard in it.
  const startNote = createNote();
  const start = numberControl<Counter>({
    key: START_KEY,
    label: own.counterStart,
    read: (counter) => counter.start,
    bounds: () => START_BOUNDS,
    tip: words.slots.typed.whole,
    note: startNote,
    texts: typedTexts(words.addons.form, 'number'),
    write: (value) => {
      if (shown !== null) deps.start(shown.id, value);
    },
  });
  const startLine = element('div', 'editor-addon__line');
  startLine.append(start.element);
  startSection.append(startHeading, startLine, startNote.element, noteLine(own.counterStartNote));
  startNote.clearsOnLeaving(startSection);
  const uses = createUsesView({
    words,
    heading: own.usedBy,
    reading,
    open: deps.open,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    goal: { text: own.counterGoal, open: deps.openGoal },
    home: () => root,
  });
  const plans = createPlanUses({
    words,
    reading,
    index,
    computer: own.counterComputer,
    openPlan: deps.openPlan,
  });
  root.append(head.element, lead, startSection, uses.element, plans.element);

  return {
    element: root,
    show(counter) {
      shown = counter;
      const number = idNumber(counter.id);
      head.show({
        field: own.counterName,
        label: counter.label,
        unnamed: words.slots.counterUnnamed,
        number: formatMessage(words.slots.slot, { slot: number }),
        about: own.aboutCounter,
      });
      start.show(counter, true);
      const lines = counterLines(index, counter.id);
      const goals = goalUses(index, counter.id);
      uses.show(
        COUNTER_ROLES.map((role) => ({
          title: own.counterRoles[role],
          lines: role === SHOWS ? [...(lines.get(role) ?? []), ...goals] : (lines.get(role) ?? []),
        })),
        rulesNaming(index, counter.id),
        own.unusedCounter,
      );
      plans.show(counter.id);
    },
    focusName: () => head.focusName(),
    focusRule: (rule) => uses.focusRule(rule),
  };
}
