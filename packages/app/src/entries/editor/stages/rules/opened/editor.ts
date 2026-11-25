import type { Rule, RuleId } from '@open-northland/data/map-format';
import {
  actionRows,
  addPause,
  deleteLine,
  duration,
  firesAtStart,
  moveAction,
  type RuleSituation,
  repeatsUnpaced,
  setRequire,
  setShortcut,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { rovingGrid } from '../../../shell/grid.js';
import { paintMark } from '../../../shell/marks.js';
import { type AboutDeps, links, objectives, sectionHeading } from './about.js';
import { type HeadDeps, NAME_KEY, ruleHeader, stateRow } from './head.js';
import { type DrawnLine, drawLine, type LineActions, lineKey, slotNoun } from './line-view.js';
import { actionLines, conditionLines, emptySlots, type LineList, type LineView } from './lines.js';
import './editor.css';

/** The four choices of how many conditions must hold, in the order of the script's `successfullif`
 *  0 to 3 (FORMAT.md "Rules"). */
const REQUIRES: readonly Rule['require'][] = ['all', 'any', 'half', 'none'];
const REQUIRE_KEYWORD = 'successfullif';
/** A select of how many must hold shows from this many conditions; one reads „Gdy:” (UI.md). */
const REQUIRE_FROM = 2;
/** How long a line a warning lands on stays outlined, in ms (UI.md "Opened rule"). */
const FLASH_MS = 1600;
/** The rows a warning outlines: a line, the state row, a list's lead and its add row. */
const ROWS = 'li, .editor-rule__state, .editor-rule__lead, .editor-rule__add';
const WARNING_SIGN = '!';

export interface RuleEditorDeps extends HeadDeps, AboutDeps {
  /** The documents a drawn rule reads; a new one among them draws it anew. */
  readonly documents: () => readonly unknown[];
  /** Open the picker of a new line of `list`. */
  readonly pick: (id: RuleId, list: LineList) => void;
  /** Whether a line of another rule the game plays switches rule `id` on. */
  readonly switchedOnByOthers: (id: RuleId) => boolean;
}

export interface RuleEditor {
  readonly element: HTMLElement;
  /** Draw rule `id` as the script holds it, with its script names under its lines while `originals`;
   *  only what changed since the last draw draws it again, the control with the focus keeping it. */
  show(id: RuleId, originals: boolean): void;
  /** Put the keyboard in the name field, its words selected. */
  focusName(): void;
  /** Put the keyboard on the first control of the line at `index` of `list`, and outline the line. */
  focusLine(list: LineList, index: number): void;
}

/**
 * The opened rule (UI.md "Opened rule"): its number, name and place in the folder, „Powiel” and
 * „Usuń”; the state row; the whole sentence on parchment and what the rule lacks, each a link to the
 * control that fixes it; „Warunki” and „Skutki”, one tab stop each; „Cele misji”; „Powiązania”. Every
 * change is one undo step.
 */
export function createRuleEditor(deps: RuleEditorDeps): RuleEditor {
  const { words, reading, index } = deps;
  const opened = words.rules.opened;
  const root = element('article', 'editor-rule');
  let drawn: { readonly id: RuleId; readonly originals: boolean; readonly from: readonly unknown[] } | null =
    null;
  let flashTimer: ReturnType<typeof setTimeout> | null = null;

  /** The element of the drawn rule whose data attribute `name` holds `value`. */
  const withData = (name: 'focus' | 'line', value: string): HTMLElement | null =>
    [...root.querySelectorAll<HTMLElement>(`[data-${name}]`)].find((node) => node.dataset[name] === value) ??
    null;
  /** Bring the control with key `key` into view and give it the keyboard; whether one was found. */
  const focusKey = (key: string): boolean => {
    const control = withData('focus', key);
    if (control === null) return false;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest' });
    return true;
  };
  /** Outline the row that holds `control` for a moment. */
  const flash = (control: Element | null): void => {
    const row = control?.closest<HTMLElement>(ROWS) ?? null;
    if (row === null) return;
    for (const lit of root.querySelectorAll<HTMLElement>('[data-flash]')) delete lit.dataset.flash;
    row.dataset.flash = '';
    if (flashTimer !== null) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => delete row.dataset.flash, FLASH_MS);
  };
  /** Where a warning lands: its control, focused and outlined. */
  const land = (key: string): void => {
    if (focusKey(key)) flash(document.activeElement);
  };

  function draw(id: RuleId, originals: boolean): void {
    const found = index.rule(id);
    if (found === undefined) {
      root.replaceChildren();
      return;
    }
    const { rule, run } = found;
    const situation = index.situation(id);
    const conditions = conditionLines(rule, situation, reading.context);
    const actions = actionLines(rule, reading.context);
    root.dataset.originals = String(originals);
    root.replaceChildren(
      ruleHeader(rule, run, deps),
      stateRow(rule, deps),
      parchment(reading.sentence(rule)),
      ...warnings(rule, [...conditions, ...actions]),
      ...conditionSection(rule, conditions, situation),
      ...actionSection(rule, actions),
      ...objectives(rule, deps),
      ...links(rule.id, deps),
    );
  }

  /** The whole rule as one sentence, on parchment. */
  function parchment(sentence: string): HTMLElement {
    const node = element('p', 'editor-rule__sentence');
    write(node, sentence);
    return node;
  }

  // ---------- what the rule lacks ----------
  function warnings(rule: Rule, lines: readonly LineView[]): HTMLElement[] {
    const items: HTMLElement[] = [];
    const item = (...content: (Node | string)[]): void => {
      const entry = element('li', '');
      const mark = element('span', 'editor-mark');
      paintMark(mark, 'warnings', WARNING_SIGN);
      const text = element('span', '');
      text.append(...content);
      entry.append(mark, text);
      items.push(entry);
    };
    const link = (text: string, key: string): HTMLButtonElement => {
      const control = button('editor-link');
      write(control, text);
      control.addEventListener('click', () => land(key));
      return control;
    };
    const empty = emptySlots(lines);
    if (empty.length > 0) {
      const named = empty.flatMap((slot, at) => [
        ...(at === 0 ? [] : [opened.joiner]),
        link(slotNoun(opened, slot.field, slot.within), lineKey(slot.list, slot.index, `slot:${slot.field}`)),
      ]);
      item(opened.fill, ...named, opened.end);
    }
    if (!rule.active && !deps.switchedOnByOthers(rule.id)) item(link(opened.neverOn, 'active'));
    if (repeatsUnpaced(rule)) {
      const time = duration(reading.context.checkSeconds, reading.context);
      item(link(formatMessage(opened.unpaced, { time }), unpacedControl(rule)));
    }
    if (items.length === 0) return [];
    const shown = element('ul', 'editor-rule__warnings');
    shown.setAttribute('aria-label', opened.warningsLabel);
    shown.append(...items);
    return [shown];
  }

  /** What fixes a rule that repeats unpaced: the pause it can take back, else the choice of how many
   *  conditions must hold, else a new condition. */
  function unpacedControl(rule: Rule): string {
    if (rule.require === 'all') return 'pause';
    return rule.conditions.length >= REQUIRE_FROM ? 'require' : 'conditions:add';
  }

  // ---------- „Warunki” and „Skutki” ----------
  const lineActions: LineActions = {
    remove(line) {
      const id = drawn?.id;
      if (id === undefined) return;
      deps.commitPaced(deleteLine(deps.script(), id, line.list, line.index), id);
    },
    move(line, by) {
      const id = drawn?.id;
      const rule = id === undefined ? undefined : index.rule(id)?.rule;
      if (id === undefined || rule === undefined) return;
      const rows = actionRows(rule.actions);
      const k = rows.findIndex((row) => row.index === line.index);
      const before = rows[k - 1];
      const after = rows[k + 1];
      const to = by < 0 ? before?.index : after === undefined ? undefined : line.index + after.count;
      if (to === undefined) return;
      deps.commit(moveAction(deps.script(), id, line.index, to));
      focusKey(lineKey('actions', to, by < 0 ? 'up' : 'down'));
    },
    shortcut(line, on) {
      const id = drawn?.id;
      if (id !== undefined) deps.commit(setShortcut(deps.script(), id, line.index, on));
    },
  };

  /** One tab stop over `lines`, drawn as the list's items. */
  function lineList(lines: readonly LineView[]): HTMLElement {
    const items = element('ol', 'editor-rule__lines');
    const drawnLines: DrawnLine[] = lines.map((view, at) =>
      drawLine(
        view,
        { number: at + 1, first: at === 0, last: at === lines.length - 1 },
        { words: opened, seatChip: reading.names.seatChip, actions: lineActions },
      ),
    );
    items.append(...drawnLines.map((line) => line.item));
    rovingGrid(items, () => drawnLines.map((line) => line.controls)).rest();
    return items;
  }

  function addButton(list: LineList, text: string, id: RuleId): HTMLButtonElement {
    const control = button('on-button', GLYPH.plus);
    control.dataset.focus = `${list}:add`;
    control.append(text);
    control.addEventListener('click', () => deps.pick(id, list));
    return control;
  }

  function conditionSection(rule: Rule, lines: readonly LineView[], situation: RuleSituation): HTMLElement[] {
    const heading = sectionHeading(opened.conditions);
    const lead = element('div', 'editor-rule__lead');
    if (lines.length === 0) write(lead, firesAtStart(rule, situation) ? opened.atStart : opened.onSwitch);
    else {
      write(lead, opened.when);
      if (lines.length >= REQUIRE_FROM) lead.append(' ', requireControl(rule));
    }
    const add = element('div', 'editor-rule__add');
    add.append(addButton('conditions', opened.addCondition, rule.id));
    // A pause paces only where every condition must hold.
    if (rule.require === 'all' && repeatsUnpaced(rule)) {
      const chip = button('editor-option');
      chip.dataset.focus = 'pause';
      write(chip, opened.addPause);
      setTip(chip, opened.addPauseTip);
      chip.addEventListener('click', () => deps.commitPaced(addPause(deps.script(), rule.id), rule.id));
      add.append(chip);
    }
    return [heading, lead, lineList(lines), add];
  }

  function requireControl(rule: Rule): HTMLElement {
    const choices: DropdownChoice<Rule['require']>[] = REQUIRES.map((id, at) => ({
      id,
      label: opened.requires[id],
      detail: `${REQUIRE_KEYWORD} ${at}`,
    }));
    const select = dropdownControl<Rule['require']>({
      label: opened.requireLabel,
      className: 'on-res-select',
      entries: choices,
      active: rule.require,
      onPick: (require) => deps.commitPaced(setRequire(deps.script(), rule.id, require), rule.id),
    });
    select.button.dataset.focus = 'require';
    select.root.classList.add('editor-rule__require');
    return select.root;
  }

  function actionSection(rule: Rule, lines: readonly LineView[]): HTMLElement[] {
    const heading = sectionHeading(opened.actions);
    const lead = element('div', 'editor-rule__lead');
    write(lead, lines.length === 0 ? reading.context.vocabulary.rule.empty : opened.inOrder);
    const add = element('div', 'editor-rule__add');
    add.append(addButton('actions', opened.addAction, rule.id));
    const section: HTMLElement[] = [heading, lead, lineList(lines), add];
    if (rule.repeat === true) {
      const hidden = element('p', 'editor-rule__op editor-rule__hidden');
      write(hidden, opened.repeatLine);
      section.push(hidden);
    }
    return section;
  }

  return {
    element: root,
    show(id, originals) {
      const from = deps.documents();
      if (
        drawn !== null &&
        drawn.id === id &&
        drawn.originals === originals &&
        drawn.from.every((document_, at) => document_ === from[at])
      )
        return;
      const same = drawn?.id === id;
      const focused =
        same && document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
          ? (document.activeElement.dataset.focus ?? null)
          : null;
      drawn = { id, originals, from };
      draw(id, originals);
      if (focused !== null && !focusKey(focused)) refocus(focused);
    },
    focusName() {
      const name = withData('focus', NAME_KEY);
      if (!(name instanceof HTMLInputElement)) return;
      name.focus();
      name.select();
    },
    focusLine(list, at) {
      const line = withData('line', lineKey(list, at, 'line'));
      const first = line?.querySelector<HTMLElement>('[data-focus]') ?? null;
      first?.focus({ preventScroll: true });
      line?.scrollIntoView({ block: 'nearest' });
      flash(line);
    },
  };

  /** After a line went, the keyboard goes to the same control of the line before, else to the list's
   *  add button. */
  function refocus(key: string): void {
    const [list, at, ...control] = key.split(':');
    if (list !== 'conditions' && list !== 'actions') return;
    const gone = Number(at);
    const earlier = [...root.querySelectorAll<HTMLElement>(`[data-line^="${list}:"]`)]
      .map((line) => Number(line.dataset.line?.split(':')[1]))
      .filter((each) => each < gone);
    const before = earlier.at(-1);
    if (before === undefined || !focusKey(lineKey(list, before, control.join(':')))) focusKey(`${list}:add`);
  }
}
