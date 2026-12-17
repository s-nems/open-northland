import { localizedMapText } from '@open-northland/content/map/strings';
import { INT32_MAX, type Language, Seat } from '@open-northland/data';
import {
  computerUsers,
  groupText,
  hiddenBy,
  LINK_KINDS,
  ownText,
  placeText,
  type RuleLink,
  ruleLinks,
  type ScriptEdit,
  type ScriptIndex,
  setObjective,
  setRule,
  shownBy,
  type TextScriptEdit,
  usedThings,
} from '@open-northland/editor/rules';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import {
  CounterRef,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type TextId,
  type TextsDocument,
  THIS_SEAT,
} from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { createSwitch } from '@open-northland/ui/parts/switch';
import { formatCountdown } from '@open-northland/world/game/map/countdown';
import { GOAL_EMPHASIS_MARK } from '@open-northland/world/game/map/mission-brief';
import { createNote, noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { counterChoices } from '../../../reading/counters.js';
import type { RuleReading } from '../../../reading/reading.js';
import { field, numberControl, selectControl, textControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { createSharedTextLine } from './shared-text.js';

/** The focus keys of „Pokaż w celach misji”, of the objective's text, of the way to its row in
 *  Teksty i pliki, and of the counter and the countdown the text prints. */
export const VISIBLE_KEY = 'visible';
export const GOAL_KEY = 'objective';
const TEXTS_KEY = 'goalTexts';
export const COUNTER_KEY = 'objectiveCounter';
export const COUNTDOWN_KEY = 'objectiveCountdown';
export const SEAT_KEY = 'objectiveSeat';
/** The chooser's entry of every seat. */
const EVERY_SEAT = '';
/** The countdown field's value of no countdown: none runs for no time. */
const NO_COUNTDOWN = 0;
/** The countdowns the field takes: none, or up to the format's whole seconds. */
const COUNTDOWN_BOUNDS = { min: NO_COUNTDOWN, max: INT32_MAX } as const;
/** The chooser's entry of no counter. */
const NO_COUNTER = '';

/** What „Cele misji” and „Powiązania” read, change and lead to. */
export interface AboutDeps {
  readonly words: EditorMessages;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  /** The main map's texts and the language the editor writes them in, the map's required one. */
  readonly strings: () => TextsDocument;
  readonly language: () => Language;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit of the main map's script and texts as one undo step. */
  readonly commitText: (edit: TextScriptEdit) => void;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
  /** Open text `text`'s row in Teksty i pliki, where its other languages are written; `back` gives the
   *  keyboard back here. */
  readonly openText: (text: TextId, trail: string, back: () => void) => void;
  /** Open place or group `id` in its tab. */
  readonly openThing: (id: string) => void;
}

export function sectionHeading(text: string): HTMLElement {
  const heading = element('h3', 'on-section');
  write(heading, text);
  return heading;
}

/** A part of the opened rule drawn once and kept up to date. */
export interface RulePart {
  readonly elements: readonly HTMLElement[];
  update(rule: Rule): void;
}

/**
 * „Cele misji”: the switch and the objective's text in the map's required language, written with the
 * rule as one undo step. A text the objectives do not show waits dimmed; one other places share offers
 * this rule its own copy.
 */
export function createObjectives(deps: AboutDeps, current: () => Rule | undefined): RulePart {
  const opened = deps.words.rules.opened;
  const row = element('label', 'editor-rule__switch editor-rule__goal');
  const text = element('span', '');
  write(text, opened.showGoal);
  setTip(text, opened.showGoalNote);
  const visible = createSwitch(opened.showGoal, opened.showGoalTip, (on) => {
    const rule = current();
    if (rule === undefined) return;
    deps.commit(setRule(deps.script(), rule.id, { setting: 'visible', value: on }));
    // Switched on, the objective's text is what the author writes next.
    if (on) goal.element.focus();
  });
  visible.element.dataset.focus = VISIBLE_KEY;
  row.append(text, visible.element);

  /** What the field says of the text: a refusal, or that an emptied text left the objectives. */
  const note = createNote();
  /** The rule whose text the author emptied, whose field stays while the rule is open. */
  let emptied: RuleId | null = null;
  const label = formatMessage(opened.goalText, { language: bcp47Tag(deps.language()).toUpperCase() });
  const goal = textControl<Rule>({
    key: GOAL_KEY,
    label,
    read(rule) {
      const record = rule.objective === undefined ? undefined : deps.strings().texts[rule.objective];
      const written = record?.[deps.language()] ?? '';
      // A text the map holds in other languages only shows as the player would read it.
      const fallback = written === '' ? localizedMapText(record, deps.language()) : undefined;
      return { text: written, fallback: fallback ?? opened.goalPlaceholder };
    },
    open: () => true,
    waits: '',
    note,
    emptied: null,
    write(typed) {
      const rule = current();
      if (rule === undefined) return;
      const edit = setObjective(deps.script(), deps.strings(), rule.id, deps.language(), typed);
      if (edit.refused !== null) {
        note.say(deps.words.shell.noFreeId);
        return;
      }
      const unlinked = rule.objective !== undefined && typed.trim() === '';
      if (unlinked) emptied = rule.id;
      deps.commitText(edit);
      if (unlinked) note.say(opened.goalEmptied);
      else setHidden(note.element, true);
    },
  });
  goal.element.dataset.focus = GOAL_KEY;
  const goalField = field(label, goal.element, null, note).element;
  goalField.classList.add('editor-rule__goaltext');
  const unseen = element('p', 'editor-note');
  // What the player sees: nothing of a rule shown without a text, and a text led by the emphasis mark
  // without the mark, in the book's accent ink.
  const missing = element('p', 'editor-rule__goalwarning');
  write(missing, opened.goalMissing);
  const emphasis = noteLine(opened.goalEmphasis);
  const shared = createSharedTextLine(opened.shared, () => {
    const rule = current();
    if (rule === undefined) return;
    const edit = ownText(deps.script(), deps.strings(), { rule: rule.id, at: 'goal' });
    if (edit.refused !== null) note.say(deps.words.shell.noFreeId);
    else deps.commitText(edit);
    // The line goes with the shared text; the keyboard stays with the objective.
    goal.element.focus();
  });
  /** Why the player does not see the text of rule `id` yet: the rules that show it in the mission
   *  objectives, or, with none, its switch. */
  const unseenNote = (id: RuleId): string => {
    const titles = shownBy(deps.index, id).map((rule) => deps.reading.title(rule));
    const [first] = titles;
    if (first === undefined) return opened.goalHidden;
    if (titles.length === 1) return formatMessage(opened.goalShownBy, { rule: first });
    return formatMessage(opened.goalShownByMany, { rules: titles.join(deps.words.shell.listJoiner) });
  };
  goalField.append(missing, emphasis, unseen, shared.element);

  const toTexts = button('editor-link');
  toTexts.dataset.focus = TEXTS_KEY;
  write(toTexts, opened.writeInTexts);
  toTexts.addEventListener('click', () => {
    const shown = current()?.objective;
    if (shown !== undefined) deps.openText(shown, opened.objectives, () => toTexts.focus());
  });
  const translations = element('p', 'editor-note editor-rule__translate');
  translations.append(toTexts);

  // Whose mission book lists the objective: every seat's, or one seat's on a map with seats.
  const seat = selectControl<Rule>({
    key: SEAT_KEY,
    label: opened.goalSeat,
    read: (rule) => (rule.objectiveSeat === undefined ? EVERY_SEAT : String(rule.objectiveSeat)),
    choices: () => [
      { id: EVERY_SEAT, label: opened.goalSeatEvery },
      // A rule for each seat lists its objective for the seat it runs for.
      ...(current()?.seats === undefined && current()?.objectiveSeat !== THIS_SEAT
        ? []
        : [{ id: THIS_SEAT, label: opened.goalSeatThis }]),
      ...deps
        .script()
        .seats.filter((row) => row.control !== 'none')
        .map((row) => ({ id: String(row.seat), label: deps.reading.names.seatText(row.seat) })),
    ],
    write(id) {
      const rule = current();
      if (rule === undefined) return;
      const chosen = id === EVERY_SEAT || id === THIS_SEAT ? undefined : Seat.safeParse(Number(id));
      const value = id === THIS_SEAT ? THIS_SEAT : chosen?.success === true ? chosen.data : undefined;
      deps.commit(setRule(deps.script(), rule.id, { setting: 'objectiveSeat', value }));
    },
  });
  seat.button.dataset.focus = SEAT_KEY;
  const seatField = field(opened.goalSeat, seat.element, null, createNote()).element;
  seatField.append(noteLine(opened.goalSeatNote));

  // The counter the text's first %d prints, while the map has any.
  const counterNote = createNote();
  const counter = selectControl<Rule>({
    key: COUNTER_KEY,
    label: opened.goalCounter,
    read: (rule) => rule.objectiveCounter ?? NO_COUNTER,
    choices: () => [
      { id: NO_COUNTER, label: opened.goalCounterNone },
      ...counterChoices(deps.reading.counters(), deps.words.rules.slots).map(({ id, label, detail }) => ({
        id,
        label: `${label} (${detail})`,
      })),
    ],
    write(id) {
      const rule = current();
      if (rule === undefined) return;
      const chosen = CounterRef.safeParse(id);
      const value = chosen.success ? chosen.data : undefined;
      deps.commit(setRule(deps.script(), rule.id, { setting: 'objectiveCounter', value }));
    },
  });
  counter.button.dataset.focus = COUNTER_KEY;
  const counterField = field(opened.goalCounter, counter.element, null, counterNote).element;
  counterField.append(noteLine(opened.goalCounterNote));

  // The time from the rule's switch on whose time left the text's first %t prints; 00:00 for none.
  const form = deps.words.rules.form;
  const countdownNote = createNote();
  const countdown = numberControl<Rule>({
    key: COUNTDOWN_KEY,
    label: opened.goalCountdown,
    read: (rule) => rule.objectiveCountdown?.seconds ?? NO_COUNTDOWN,
    bounds: () => COUNTDOWN_BOUNDS,
    tip: form.timeTip,
    note: countdownNote,
    texts: typedTexts(form, 'time'),
    clock: true,
    format: formatCountdown,
    write(seconds) {
      const rule = current();
      if (rule === undefined) return;
      const value = seconds === NO_COUNTDOWN ? undefined : seconds;
      deps.commit(setRule(deps.script(), rule.id, { setting: 'objectiveCountdown', value }));
    },
  });
  countdown.input.dataset.focus = COUNTDOWN_KEY;
  const countdownField = field(opened.goalCountdown, countdown.element, null, countdownNote).element;
  countdownField.append(noteLine(opened.goalCountdownNote));
  // Few objectives print a number: both fields wait folded until the rule holds one or the author
  // opens them.
  const numbers = element('details', 'editor-rule__goalnumbers');
  const numbersTitle = element('summary', '');
  write(numbersTitle, opened.goalNumbers);
  numbers.append(numbersTitle, counterField, countdownField);
  let shownRule: RuleId | null = null;
  return {
    elements: [sectionHeading(opened.objectives), row, goalField, translations, seatField, numbers],
    update(rule) {
      visible.update(rule.visible === true, true);
      const prints = rule.objectiveCounter !== undefined || rule.objectiveCountdown !== undefined;
      // A note belongs to the rule it was said for.
      if (rule.id !== shownRule) {
        setHidden(note.element, true);
        emptied = null;
        numbers.open = prints;
      } else if (prints) numbers.open = true;
      shownRule = rule.id;
      goal.show(rule, true);
      shared.show(rule.objective === undefined ? 0 : deps.reading.places(rule.objective));
      const held = rule.objective !== undefined;
      const asked = rule.visible || held || emptied === rule.id;
      // A text the objectives do not show waits, dimmed, saying so.
      goalField.dataset.idle = String(!rule.visible && held);
      setHidden(unseen, rule.visible || !held);
      if (!rule.visible && held) write(unseen, unseenNote(rule.id));
      const read = deps.reading.goal(rule).trim();
      const blank = rule.visible && read === '';
      goalField.dataset.missing = String(blank);
      setHidden(missing, !blank);
      setHidden(emphasis, !read.startsWith(GOAL_EMPHASIS_MARK));
      setHidden(goalField, !asked);
      setHidden(translations, !held);
      seat.show(rule, true);
      setHidden(seatField, !asked);
      counter.show(rule, true);
      setHidden(
        counterField,
        !asked || (deps.reading.counters().length === 0 && rule.objectiveCounter === undefined),
      );
      countdown.show(rule, true);
      setHidden(numbers, !asked);
    },
  };
}

/**
 * „Powiązania”: the rules that switch rule `id` on or off, show it among the objectives or hide it there,
 * or wait for it, each a link that opens it, then „Używa:” with its places and groups, each a link to its
 * form. It is drawn anew only when what it says changed.
 */
export function createLinks(deps: AboutDeps): { readonly element: HTMLElement; update(id: RuleId): void } {
  const { reading } = deps;
  const opened = deps.words.rules.opened;
  const body = element('div', 'editor-rule__about');
  let said = '';
  const paragraph = (lead: string, items: readonly (Node | string)[]): HTMLElement => {
    const node = element('p', 'editor-rule__links');
    node.append(
      `${lead} `,
      ...items.flatMap((item, at) => (at === 0 ? [item] : [deps.words.shell.listJoiner, item])),
      opened.end,
    );
    return node;
  };
  return {
    element: body,
    update(id) {
      const found = ruleLinks(deps.index, id);
      const hiders = hiddenBy(deps.index, id);
      const titled = (lead: string, rules: readonly RuleLink[]) => ({
        lead,
        titles: rules.map(({ rule, skipped }) => {
          const title = reading.title(rule);
          return { rule, text: skipped ? formatMessage(opened.skippedRule, { rule: title }) : title };
        }),
      });
      // A rule that hides it is no link of the flow, but the panel lists it beside those that show it.
      const kinds = LINK_KINDS.flatMap((kind) => {
        const rules = found.get(kind);
        const listed = rules === undefined ? [] : [titled(opened.linkKinds[kind], rules)];
        return kind === 'shown' && hiders.length > 0 ? [...listed, titled(opened.hiddenBy, hiders)] : listed;
      });
      // A rule a computer plan switches on names no rule, so the plans stand beside the links.
      const plans = computerUsers(deps.index, id).map((seat) => reading.names.seatText(seat));
      const things = usedThings(deps.index, reading.names, id).map((thing) =>
        thing.kind === 'place'
          ? {
              id: thing.place.id,
              text: formatMessage(opened.usedThings[thing.place.kind], {
                name: placeText(thing.place.id, reading.context),
              }),
            }
          : {
              id: thing.group.id,
              text: formatMessage(opened.usedThings[thing.group.kind], {
                name: groupText(thing.group.id, reading.context),
              }),
            },
      );
      const saying = JSON.stringify([kinds, plans, things]);
      if (saying === said) return;
      said = saying;
      const parts: HTMLElement[] = [];
      for (const { lead, titles } of kinds) {
        const links = titles.map(({ rule, text }) => {
          const control = button('editor-link');
          write(control, text);
          control.addEventListener('click', () => deps.select(rule));
          return control;
        });
        parts.push(paragraph(lead, links));
      }
      if (plans.length > 0) parts.push(paragraph(opened.planOn, plans));
      if (kinds.length === 0 && plans.length === 0) {
        const none = element('p', 'editor-rule__links');
        write(none, opened.noLinks);
        parts.push(none);
      }
      if (things.length > 0) {
        const links = things.map(({ id: thing, text }) => {
          const control = button('editor-link');
          write(control, text);
          control.addEventListener('click', () => deps.openThing(thing));
          return control;
        });
        parts.push(paragraph(opened.uses, links));
      }
      body.replaceChildren(sectionHeading(opened.links), ...parts);
    },
  };
}
