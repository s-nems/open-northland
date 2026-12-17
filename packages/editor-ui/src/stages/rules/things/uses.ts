import {
  type GoalUse,
  type LineUse,
  lineOf,
  type PlanUse,
  planUses,
  rulesNaming,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { RuleId } from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { RuleReading } from '../../../reading/reading.js';
import { cappedList } from '../list/capped-list.js';
import { sectionHead } from './section.js';

/** Editor design value: the lines a group lists before it counts the rest, which „Pokaż te reguły na
 *  liście” shows all of. */
export const SHOWN_LINES = 20;

/** A list of the form, {@link SHOWN_LINES} of `items` and then `andMore` counting the rest. */
export function thingList<Item>(
  items: readonly Item[],
  item: (each: Item) => HTMLElement,
  andMore: string,
): HTMLElement {
  return cappedList('editor-thing__list', items, item, SHOWN_LINES, (count) =>
    formatMessage(andMore, { count }),
  );
}

/** A line that says what the rules lack and a button that adds a rule that has it, shown while they
 *  lack it. */
export function lackLine(text: string, label: string, run: () => void) {
  const root = element('div', 'editor-thing__lack');
  const add = button('on-button');
  write(add, label);
  add.addEventListener('click', run);
  root.append(noteLine(text), add);
  return {
    element: root,
    show(lacking: boolean): void {
      setHidden(root, !lacking);
    },
  };
}

/** The lines that do one thing with a place, a group, a tribute, a signal or a counter, under their
 *  heading; a counter's goal texts stand among them. */
export interface LineGroup {
  readonly title: string;
  readonly lines: readonly (ThingLine | GoalUse)[];
}

const isLine = (use: ThingLine | GoalUse): use is ThingLine => 'list' in use;

export interface UsesDeps {
  readonly words: EditorMessages['rules'];
  /** „Używają go reguły”, in the gender of the thing. */
  readonly heading: string;
  readonly reading: RuleReading;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly open: (line: ThingLine) => void;
  /** Show on the Reguły tab every rule that names the thing shown. */
  readonly showAll: () => void;
  /** What a rule whose goal text names the thing says under its link, and opening that rule on the
   *  Reguły tab at its goal text; only a form that lists goal texts has it. */
  readonly goal?: { readonly text: string; readonly open: (rule: RuleId) => void };
  /** Where the keyboard goes when the link it was on goes and no link is left. */
  readonly home: () => HTMLElement;
}

export interface UsesView {
  readonly element: HTMLElement;
  /** Show `groups`, each group's lines in run order; `count` rules name the thing, and `none` says so
   *  while none does, null where another line of the form does. */
  show(groups: readonly LineGroup[], count: number, none: string | null): void;
  /** Put the keyboard on the first link to rule `rule`; whether one is listed. */
  focusRule(rule: RuleId): boolean;
}

/**
 * „Używają go reguły” of a thing: a button that shows them all on the rule list, then per group a link
 * `#n „name”` for each line, which opens its rule at that line, with the line's sentence beside it. A
 * group lists {@link SHOWN_LINES} lines and counts the rest. The keyboard stays on the link to the rule
 * it was on when the lines are drawn again.
 */
export function createUsesView(deps: UsesDeps): UsesView {
  const { words, reading } = deps;
  const root = element('section', 'editor-thing__uses');
  const all = button('editor-thing__all');
  all.addEventListener('click', () => deps.showAll());
  const none = element('p', 'editor-note');
  const groups = element('div', 'editor-thing__groups');
  root.append(sectionHead(deps.heading, null, all), none, groups);

  const link = (line: ThingLine | GoalUse): HTMLElement => {
    const item = element('li', 'editor-thing__use');
    const open = button('editor-thing__link');
    open.dataset.rule = line.rule;
    const title = reading.title(line.rule);
    write(open, line.skipped ? formatMessage(words.opened.skippedRule, { rule: title }) : title);
    open.addEventListener('click', () => (isLine(line) ? deps.open(line) : deps.goal?.open(line.rule)));
    const sentence = element('small', '');
    const said = isLine(line) ? (reading.lineText(line) ?? '') : (deps.goal?.text ?? '');
    write(sentence, said);
    // The row keeps to one line, which cuts a long sentence.
    setTip(item, said);
    item.append(open, sentence);
    return item;
  };
  const group = ({ title, lines }: LineGroup): HTMLElement => {
    const block = element('div', 'editor-thing__group');
    const caption = element('h5', 'editor-thing__caption');
    write(caption, title);
    block.append(caption, thingList(lines, link, words.list.delete.andMore));
    return block;
  };
  const linkTo = (rule: string): HTMLElement | null =>
    [...groups.querySelectorAll<HTMLElement>('.editor-thing__link')].find(
      (each) => each.dataset.rule === rule,
    ) ?? null;

  return {
    element: root,
    show(shown, count, empty) {
      const focused = document.activeElement;
      const on =
        focused instanceof HTMLElement && groups.contains(focused) ? focused.dataset.rule : undefined;
      write(all, formatMessage(words.things.showUsers, { count }));
      setHidden(all, count === 0);
      write(none, empty ?? '');
      setHidden(none, count > 0 || empty === null);
      groups.replaceChildren(...shown.filter((each) => each.lines.length > 0).map(group));
      if (on === undefined) return;
      const back = linkTo(on) ?? (count > 0 ? all : deps.home());
      back.focus({ preventScroll: true });
    },
    focusRule(rule) {
      const found = linkTo(rule);
      found?.focus();
      return found !== null;
    },
  };
}

/** What the line of the computer plans that name a thing reads and leads to. */
export interface PlanUsesDeps extends Pick<UsesDeps, 'words' | 'reading'> {
  readonly index: ScriptIndex;
  /** What the line says of the computer plans that name the thing, with `{seats}`. */
  readonly computer: string;
  /** Open a seat's computer plan on the field that names the thing; `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
}

export interface LineUsesDeps extends UsesDeps, PlanUsesDeps {}

/** The placeholder of the seats a line of the computer plans names. */
const SEATS = '{seats}';

/** `template` with its `{seats}` written as a link per seat into the plan, between the list's joiners. */
function writeSeatLinks(
  line: HTMLElement,
  template: string,
  uses: readonly PlanUse[],
  deps: Pick<PlanUsesDeps, 'reading' | 'words' | 'openPlan'>,
): void {
  const at = template.indexOf(SEATS);
  const links = uses.flatMap((use, index): Node[] => {
    const link = button('editor-thing__link');
    write(link, deps.reading.names.seatText(use.seat));
    link.addEventListener('click', () => deps.openPlan(use, () => link.focus()));
    return index === 0 ? [link] : [document.createTextNode(deps.words.vocabulary.values.list), link];
  });
  if (at < 0) line.replaceChildren(template, ...links);
  else line.replaceChildren(template.slice(0, at), ...links, template.slice(at + SEATS.length));
}

/** One line naming the computer plans that use a thing, each a link into the plan on the field that
 *  names it; hidden while no plan does. */
export function createPlanUses(deps: PlanUsesDeps): {
  readonly element: HTMLElement;
  show(id: string): void;
} {
  const root = element('section', 'editor-thing__waits');
  const line = element('p', '');
  root.append(line);
  return {
    element: root,
    show(id) {
      const plans = planUses(deps.index, id);
      writeSeatLinks(line, deps.computer, plans, deps);
      setHidden(root, plans.length === 0);
    },
  };
}

export interface LineUses {
  readonly element: HTMLElement;
  /** Show the uses of thing `id`, `none` while no rule names it. */
  show(id: string, none: string): void;
  focusRule(rule: RuleId): boolean;
}

/**
 * The uses of a place or a group: its lines under „W warunkach” and „W skutkach”, then one line naming
 * the computer plans that use it ({@link createPlanUses}).
 */
export function createLineUses(deps: LineUsesDeps): LineUses {
  const { words, index } = deps;
  const uses = createUsesView(deps);
  const computer = createPlanUses(deps);
  const root = element('div', '');
  root.append(uses.element, computer.element);
  return {
    element: root,
    show(id, none) {
      const lines = index
        .usesOf(id)
        .filter((use): use is LineUse => use.where === 'line')
        .map((use) => lineOf(use));
      uses.show(
        [
          { title: words.things.roles.conditions, lines: lines.filter((each) => each.list === 'conditions') },
          { title: words.things.roles.actions, lines: lines.filter((each) => each.list === 'actions') },
        ],
        rulesNaming(index, id),
        none,
      );
      computer.show(id);
    },
    focusRule: (rule) => uses.focusRule(rule),
  };
}
