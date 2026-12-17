import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import {
  type AnyCounter,
  COUNTER_ROLES,
  type CounterRole,
  counterLines,
  goalUses,
  isSharedCounter,
  type LabelRefusal,
  type OptionDraft,
  type PlanUse,
  rulesNaming,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import type {
  CounterId,
  CounterRef,
  CounterValueName,
  RuleId,
  SharedCounterId,
} from '@open-northland/map-format';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { createNote } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { counterNumber } from '../../../reading/counters.js';
import type { RuleReading } from '../../../reading/reading.js';
import { HOME_ATTRIBUTE, numberControl, switchControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { createThingHead } from '../things/head.js';
import { explanationOf } from '../things/section.js';
import { createPlanUses, createUsesView } from '../things/uses.js';
import { type CounterOptionDeps, createCounterOption } from './counter-option.js';
import { createCounterValues } from './counter-values.js';

/** The role a goal text that prints the counter stands under. */
const SHOWS: CounterRole = 'shows';
/** The focus key of the start value's field. */
const START_KEY = 'counter.start';
/** The focus key of the switch that shares the counter. */
const SHARED_KEY = 'counter.shared';
/** The start values the field takes: any whole number the format holds. */
const START_BOUNDS = { min: INT32_MIN, max: INT32_MAX } as const;

export interface CounterFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly rename: (id: CounterRef, typed: string) => LabelRefusal | null;
  readonly delete: (id: CounterRef) => void;
  /** Start counter `id` at `start`. */
  readonly start: (id: CounterRef, start: number) => void;
  /** Name `values` of counter `id`. */
  readonly values: (id: CounterRef, values: readonly CounterValueName[]) => void;
  /** The choice the player makes of a counter's start. */
  readonly option: Pick<CounterOptionDeps, 'text' | 'offered' | 'count'> & {
    readonly write: (id: CounterRef, option: OptionDraft | null) => void;
  };
  /** Whether a counter may be shared: the map has sub-maps. */
  /** Give each player a counter of his own, or make it one counter again. */
  readonly perSeat: (id: CounterId, on: boolean) => void;
  readonly sharable: () => boolean;
  /** Share counter `id` with every map, or give each map that names it one of its own. */
  readonly share: (id: CounterId) => void;
  readonly unshare: (id: SharedCounterId) => void;
  /** The rules of other maps that name a shared counter. */
  readonly elsewhere: { readonly element: HTMLElement; show(id: string | null): void };
  readonly open: (line: ThingLine) => void;
  /** Open rule `rule` on the Reguły tab, the keyboard on its goal text. */
  readonly openGoal: (rule: RuleId) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  readonly showAll: (counter: AnyCounter) => void;
}

export interface CounterForm {
  readonly element: HTMLElement;
  show(counter: AnyCounter): void;
  focusName(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
}

/**
 * A counter's form: its name and number, what a counter is, whether every map shares it, the value it
 * starts the map at, its named values, the choice the player makes before the game, the lines of the
 * rules that set it, add to it, compare it and show it, a goal text that shows it among them,
 * each a link, the computer plans that compare it and the rules of other maps that name a shared one.
 */
export function createCounterForm(deps: CounterFormDeps): CounterForm {
  const { words, reading, index } = deps;
  const own = words.signals;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let shown: AnyCounter | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    explain: words.things.explainThing,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
    perSeat: {
      label: words.things.perSeat,
      tip: words.things.perSeatTip,
      set: (on) => {
        if (shown !== null && !isSharedCounter(shown.id)) deps.perSeat(shown.id as CounterId, on);
      },
    },
  });
  const startSection = element('section', 'editor-thing__setting');
  // One field for every counter shown, so a confirmed value keeps the keyboard in it.
  const startNote = createNote();
  const start = numberControl<AnyCounter>({
    key: START_KEY,
    label: own.counterStart,
    read: (counter) => counter.start,
    bounds: () => START_BOUNDS,
    tip: words.slots.typed.whole,
    note: startNote,
    texts: typedTexts(words.form, 'number'),
    write: (value) => {
      if (shown !== null) deps.start(shown.id, value);
    },
  });
  const startLine = element('div', 'editor-form__line');
  const startName = element('span', '');
  write(startName, own.counterStart);
  // What the author calls the start value.
  const startNamed = element('span', 'editor-form__unit');
  const startMeans = explanationOf(words, own.counterStart, own.counterStartNote);
  startLine.append(startName, start.element, startNamed, startMeans.button);
  startSection.append(startLine, startMeans.text, startNote.element);
  startNote.clearsOnLeaving(startSection);
  const shared = switchControl<AnyCounter>({
    key: SHARED_KEY,
    label: own.shared,
    read: (counter) => isSharedCounter(counter.id),
    write() {
      if (shown === null) return;
      const { id } = shown;
      if (isSharedCounter(id)) deps.unshare(id);
      else deps.share(id);
      // A map without sub-maps offers no sharing, so the switch went with the press.
      if (sharedSection.hidden) root.focus({ preventScroll: true });
    },
  });
  const sharedRow = element('label', 'editor-form__switch');
  const sharedText = element('span', '');
  write(sharedText, own.shared);
  sharedRow.append(sharedText, shared.element);
  const sharedMeans = explanationOf(words, own.shared);
  const sharedLine = element('div', 'editor-form__line');
  sharedLine.append(sharedRow, sharedMeans.button);
  const sharedSection = element('section', 'editor-thing__setting');
  sharedSection.append(sharedLine, sharedMeans.text);
  const values = createCounterValues({
    words,
    bounds: START_BOUNDS,
    write: (next) => {
      if (shown !== null) deps.values(shown.id, next);
    },
  });
  const option = createCounterOption({
    ...deps.option,
    words,
    bounds: START_BOUNDS,
    write: (next) => {
      if (shown !== null) deps.option.write(shown.id, next);
    },
  });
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
  root.append(
    head.element,
    sharedSection,
    startSection,
    values.element,
    option.element,
    uses.element,
    plans.element,
    deps.elsewhere.element,
  );

  return {
    element: root,
    show(counter) {
      shown = counter;
      const isShared = isSharedCounter(counter.id);
      head.show({
        field: own.counterName,
        label: counter.label,
        unnamed: words.slots.counterUnnamed,
        number: counterNumber(counter.id, words.slots),
        about: [own.counterLead, own.aboutCounter],
        // A counter every map shares is one counter, and so is one the player picks the start of.
        ...(isShared
          ? {}
          : {
              perSeat: {
                on: 'perSeat' in counter && counter.perSeat === true,
                ...(counter.option === undefined ? {} : { refused: words.things.perSeatOption }),
              },
            }),
      });
      setHidden(sharedSection, !isShared && !deps.sharable());
      shared.show(counter, true);
      sharedMeans.say([isShared ? own.sharedNote : own.ownNote]);
      start.show(counter, true);
      write(startNamed, counter.values?.find((each) => each.value === counter.start)?.label ?? '');
      values.show(counter);
      option.show(counter);
      // Each player's own counter starts at one value, so the player picks none.
      setHidden(option.element, 'perSeat' in counter && counter.perSeat === true);
      const lines = counterLines(index, counter.id);
      const goals = goalUses(index, counter.id);
      uses.show(
        COUNTER_ROLES.map((role) => ({
          title: own.counterRoles[role],
          lines: role === SHOWS ? [...(lines.get(role) ?? []), ...goals] : (lines.get(role) ?? []),
        })),
        rulesNaming(index, counter.id),
        isShared ? own.unusedHere : own.unusedCounter,
      );
      plans.show(counter.id);
      deps.elsewhere.show(isShared ? counter.id : null);
    },
    focusName: () => head.focusName(),
    focusRule: (rule) => uses.focusRule(rule),
  };
}
