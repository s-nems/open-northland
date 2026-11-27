import type { RuleId } from '@open-northland/data/map-format';
import type { ScriptIndex } from '@open-northland/editor/rules';
import { button, element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { cappedList, noteLine } from '../listing.js';
import type { RuleReading } from '../reading.js';
import { type LineUse, lineOf, type PlanUse, planUses, rulesNaming, type ThingLine } from './lines.js';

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

/** The lines that do one thing with a place, a group, a tribute or a signal, under their heading. */
export interface LineGroup {
  readonly title: string;
  readonly lines: readonly ThingLine[];
}

export interface UsesDeps {
  readonly words: EditorMessages['rules'];
  /** „Używają go reguły”, in the gender of the thing. */
  readonly heading: string;
  readonly reading: RuleReading;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly open: (line: ThingLine) => void;
  /** Show on the Reguły tab every rule that names the thing shown. */
  readonly showAll: () => void;
  /** Where the keyboard goes when the link it was on goes and no link is left. */
  readonly home: () => HTMLElement;
}

export interface UsesView {
  readonly element: HTMLElement;
  /** Show `groups`, each group's lines in run order; `count` rules name the thing, and `none` says so
   *  while none does. */
  show(groups: readonly LineGroup[], count: number, none: string): void;
  /** Put the keyboard on the first link to rule `rule`; whether one is listed. */
  focusRule(rule: RuleId): boolean;
}

/**
 * „Używają go reguły” of a thing (UI.md "Points, areas, groups, recipes"): a button that shows them all
 * on the rule list, then per group a link `#n „name”` for each line, which opens its rule at that line,
 * with the line's sentence under it. A group lists {@link SHOWN_LINES} lines and counts the rest. The
 * keyboard stays on the link to the rule it was on when the lines are drawn again.
 */
export function createUsesView(deps: UsesDeps): UsesView {
  const { words, reading } = deps;
  const root = element('section', 'editor-thing__uses');
  const heading = element('h4', 'on-section');
  write(heading, deps.heading);
  const all = button('on-button');
  all.addEventListener('click', () => deps.showAll());
  const none = element('p', 'editor-note');
  const groups = element('div', 'editor-thing__groups');
  root.append(heading, all, none, groups);

  const link = (line: ThingLine): HTMLElement => {
    const item = element('li', 'editor-thing__use');
    const open = button('editor-thing__link');
    open.dataset.rule = line.rule;
    const title = reading.title(line.rule);
    write(open, line.skipped ? formatMessage(words.opened.skippedRule, { rule: title }) : title);
    open.addEventListener('click', () => deps.open(line));
    const sentence = element('small', '');
    write(sentence, reading.lineText(line) ?? '');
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
      write(none, empty);
      setHidden(none, count > 0);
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

export interface LineUsesDeps extends UsesDeps {
  readonly index: ScriptIndex;
  /** What the line under the links says of the computer plans that name the thing, with `{seats}`. */
  readonly computer: string;
  /** Open a seat's computer plan on the field that names the thing; `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
}

/** The placeholder of the seats a line of the computer plans names. */
const SEATS = '{seats}';

/** `template` with its `{seats}` written as a link per seat into the plan, between the list's joiners. */
function writeSeatLinks(
  line: HTMLElement,
  template: string,
  uses: readonly PlanUse[],
  deps: Pick<LineUsesDeps, 'reading' | 'words' | 'openPlan'>,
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

export interface LineUses {
  readonly element: HTMLElement;
  /** Show the uses of thing `id`, `none` while no rule names it. */
  show(id: string, none: string): void;
  focusRule(rule: RuleId): boolean;
}

/**
 * The uses of a place or a group: its lines under „W warunkach” and „W skutkach”, then one line naming
 * the computer plans that use it, each a link into the plan on the field that names it.
 */
export function createLineUses(deps: LineUsesDeps): LineUses {
  const { words, index } = deps;
  const uses = createUsesView(deps);
  const computer = element('section', 'editor-thing__waits');
  const line = element('p', '');
  computer.append(line);
  const root = element('div', '');
  root.append(uses.element, computer);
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
      const plans = planUses(index, id);
      writeSeatLinks(line, deps.computer, plans, deps);
      setHidden(computer, plans.length === 0);
    },
    focusRule: (rule) => uses.focusRule(rule),
  };
}
