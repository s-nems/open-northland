import type { MapModel } from '@open-northland/editor/model';
import {
  actionRows,
  addPause,
  deleteLine,
  duplicateLine,
  firesAtStart,
  flippedSlot,
  GAP,
  lineCopyRefused,
  moveActionRow,
  moveCondition,
  movedConditions,
  NOT_FLIP,
  type OptionalPart,
  ownGroups,
  type PacedEdit,
  type RuleSituation,
  repeatsUnpaced,
  type SlotLine,
  sentenceText,
  setConditionNegated,
  setLine,
  setRequire,
  setShortcut,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { RULE_REQUIREMENTS, type Rule, type RuleId } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { createFlash } from '../../../controls/flash.js';
import { clearNotes } from '../../../controls/note.js';
import { KIND_FIELD, type SlotTarget } from '../../../rule-lines/editing.js';
import {
  createLineList,
  type LineActions,
  lineKey,
  OPTIONS_CONTROL,
  slotNoun,
} from '../../../rule-lines/line-view.js';
import {
  actionLines,
  conditionLines,
  type EquipmentLines,
  type LineList,
  type LineView,
} from '../../../rule-lines/lines.js';
import { optionalLabel } from '../../../rule-lines/sentence-view.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { HOME_ATTRIBUTE } from '../form/fields.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import { equipmentGroupLabel } from '../slots/equipment.js';
import { type AboutDeps, createLinks, createObjectives, sectionHeading } from './about.js';
import { createRuleHead, type HeadDeps, STATE_KEYS } from './head.js';
import { startsMarchChain } from './march-chain.js';
import { createRemarks, REQUIRE_FROM, type RemarksDeps } from './remarks.js';
import { createRuleSeats } from './seats.js';
import { createTravelCounters } from './travel-counters.js';
import './editor.css';
import type { Popover } from '../../../controls/popover.js';

/** The rows a warning outlines: a line, the state row, a list's lead and its add row. */
const ROWS = 'li, .editor-rule__state, .editor-rule__lead, .editor-rule__add';

export interface RuleEditorDeps extends HeadDeps, AboutDeps, Pick<RemarksDeps, 'outOfPlay'> {
  readonly model: MapModel;
  /** The documents a drawn rule reads; a new one among them draws it anew. */
  readonly documents: () => readonly unknown[];
  /** Commit an edit that may change the rule's pace, and say how it did; `removed` is the line it took
   *  out, as its sentence reads it. */
  readonly commitPaced: (edit: PacedEdit, rule: RuleId, removed?: string) => void;
  /** Open the picker of a new line of `list`. */
  readonly pick: (id: RuleId, list: LineList) => void;
  /** Open the popover of a slot. */
  readonly openSlot: (target: SlotTarget) => void;
  /** The editor's frame and the visible box of the column, which a line's options keep inside. */
  readonly frame: () => HTMLElement;
  readonly area: () => HTMLElement;
  /** Go where a slot leads, as its popover's way there does; whether it led anywhere. */
  readonly followSlot: (target: SlotTarget) => boolean;
  /** What shows the place or group a slot stores on the map; null for anything else. */
  readonly shower: (stored: unknown) => (() => void) | null;
  /** Whether a line that gives people offers its equipment. */
  readonly equipment: EquipmentLines;
  /** A passing note at the bottom of the window. */
  readonly toast: (text: string) => void;
  /** „Scal marsze w trasę”: ask about merging the chain of marches action `line` of `rule` starts. */
  readonly mergeMarches: (rule: RuleId, line: number) => void;
  /** Hears of the line of the drawn rule a drag carries, which the rule list may take, and of null
   *  once the drag ended. */
  readonly carry: (line: CarriedLine | null) => void;
}

/** A line of a rule, carried by a drag. */
export interface CarriedLine {
  readonly rule: RuleId;
  readonly list: LineList;
  readonly index: number;
}

export interface RuleEditor {
  readonly element: HTMLElement;
  /**
   * Draw rule `id` as the script holds it, with the Check stage's remarks about it, `checks`. What did
   * not change stays as it is, so the focus and a press begun on a control stay; a rule opened anew
   * opens at its top.
   */
  show(id: RuleId, checks: readonly string[]): void;
  /** Put the keyboard in the name field, its words selected. */
  focusName(): void;
  /** Put the keyboard on the first control of the line at `index` of `list`, and outline the line. */
  /** Put the keyboard on line `index` of `list`, on the control of its `field` where it has one. */
  focusLine(list: LineList, index: number, field?: string | null): void;
  /** Put the keyboard on the control with focus key `key` and outline its row; on the name while the
   *  rule shows no such control. */
  focusControl(key: string): void;
  /** The options a line opened, while they are open. */
  options(): Popover | null;
  dispose(): void;
}

/**
 * The opened rule: its head, what it lacks, „Warunki” and „Skutki” one tab stop
 * each, „Cele misji” and „Powiązania”. It is drawn once and kept up to date. Every change is one undo
 * step.
 */
export function createRuleEditor(deps: RuleEditorDeps): RuleEditor {
  const { words, reading, index } = deps;
  const opened = words.rules.opened;
  const root = element('article', 'editor-rule');
  // Esc in the name field or in the objective's text leaves the keyboard here.
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let drawn: { readonly id: RuleId; readonly from: readonly unknown[] } | null = null;
  const lit = createFlash();
  const current = (): Rule | undefined => (drawn === null ? undefined : index.rule(drawn.id)?.rule);

  /** The element of the drawn rule whose data attribute `name` holds `value`. */
  const withData = (name: 'focus' | 'line', value: string): HTMLElement | null =>
    [...root.querySelectorAll<HTMLElement>(`[data-${name}]`)].find((node) => node.dataset[name] === value) ??
    null;
  /** Bring the control with key `key` into view and give it the keyboard; whether one was found. */
  const focusKey = (key: string): boolean => {
    const control = withData('focus', key);
    if (control === null) return false;
    // A control folded away shows before it takes the keyboard.
    control.closest('details')?.setAttribute('open', '');
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest' });
    return true;
  };
  /** Outline the row that holds `control` for a moment. */
  const flash = (control: Element | null): void => lit.show(control?.closest<HTMLElement>(ROWS) ?? null);

  // ---------- „Warunki” and „Skutki” ----------
  /** Slot `field` of `line` opened from `anchor`, the keyboard given back to the first of `keys` the
   *  rule shows; undefined once the line went. */
  const targetOf = (
    line: LineView,
    field: string,
    anchor: HTMLButtonElement,
    within: OptionalPart | null,
    shown: boolean,
    keys: readonly string[],
  ): SlotTarget | undefined => {
    const id = drawn?.id;
    const held = current()?.[line.list][line.index];
    if (id === undefined || held === undefined) return undefined;
    return {
      rule: id,
      list: line.list,
      index: line.index,
      kind: held.kind,
      field,
      anchor,
      host: root,
      optional: within === null ? null : { label: optionalLabel(within), shown },
      noun: slotNoun(opened, field, within),
      // A line that became another gives the keyboard to its first control.
      refocus: () => {
        if (!keys.some(focusKey)) focusLine(line.list, line.index);
      },
      // The options' button opens the options, not the slot again.
      reopen: () =>
        keys.some((key) => {
          if (key.endsWith(`:${OPTIONS_CONTROL}`)) return false;
          const control = withData('focus', key);
          control?.click();
          return control !== null;
        }),
    };
  };
  const lineActions: LineActions = {
    remove(line) {
      const id = drawn?.id;
      if (id === undefined) return;
      const removed = sentenceText(line.sentence, GAP);
      deps.commitPaced(deleteLine(deps.script(), id, line.list, line.index), id, removed);
    },
    move(line, by) {
      const rule = current();
      if (rule === undefined) return null;
      if (line.list === 'conditions') {
        const edit = moveCondition(deps.script(), rule.id, line.index, line.index + by);
        if (edit === null) {
          deps.toast(opened.timeStays);
          return null;
        }
        deps.commit(edit);
        return edit.at;
      }
      // An action moves past a whole row: a shortcut's pair, or people with their equipment.
      const rows = actionRows(rule.actions, ownGroups(deps.script()));
      const place = rows.findIndex((row) => row.index === line.index) + by;
      const edit = place < 0 ? null : moveActionRow(deps.script(), rule.id, line.index, place);
      if (edit === null) return null;
      deps.commit(edit);
      return edit.at;
    },
    shortcut(line, on) {
      const id = drawn?.id;
      if (id !== undefined) deps.commit(setShortcut(deps.script(), id, line.index, on));
    },
    slot(line, field, anchor, within, shown) {
      const keys = [
        lineKey(line.list, line.index, `slot:${field}`),
        lineKey(line.list, line.index, OPTIONS_CONTROL),
      ];
      const target = targetOf(line, field, anchor, within, shown, keys);
      if (target !== undefined) deps.openSlot(target);
    },
    flip(line, field) {
      const rule = current();
      const flipped = rule?.[line.list][line.index];
      if (rule === undefined || flipped === undefined) return;
      // The line stands in the list it was read from.
      const slot = { list: line.list, line: flipped } as SlotLine;
      if (field === NOT_FLIP && slot.list === 'conditions')
        deps.commit(setConditionNegated(deps.script(), rule.id, line.index, slot.line.not !== true));
      else deps.commit(setLine(deps.script(), rule.id, line.index, flippedSlot(slot, field)));
      // A press changes the line at once, so it says how the line reads now; Ctrl + Z takes it back.
      const change = line.flips.find((flip) => flip.field === field);
      if (change !== undefined)
        deps.toast(formatMessage(opened.flipped, { sentence: sentenceText(change.sentence, GAP) }));
      // A flip the line shows as an icon keeps the keyboard, one of its options goes back to their button.
      [`flip:${field}`, OPTIONS_CONTROL].some((control) => focusKey(lineKey(line.list, line.index, control)));
    },
  };
  /** Line `line` copied right below it, the keyboard on the copy so the author changes a value at once;
   *  a copy of people with equipment joins a group of its own, which a toast names. */
  const copyLine = (line: LineView): void => {
    const id = drawn?.id;
    if (id === undefined) return;
    const script = deps.script();
    const label = equipmentGroupLabel(words, script);
    const edit = duplicateLine(script, id, line.list, line.index, label);
    if (edit.refused !== null) {
      deps.toast(edit.refused === 'oneInterval' ? opened.duplicateTime : refusalText(words, edit.refused));
      return;
    }
    deps.commit(edit);
    focusLine(line.list, edit.at);
    if (edit.group !== null) {
      const group = formatMessage(words.rules.vocabulary.values.quoted, { text: label });
      deps.toast(formatMessage(opened.duplicatedGroup, { group }));
    }
  };
  /** Line `line` dropped at place `to` of its list, counted without it, as one step, the keyboard on it. */
  const dropLine = (line: LineView, to: number): void => {
    const rule = current();
    if (rule === undefined) return;
    const edit =
      line.list === 'conditions'
        ? moveCondition(deps.script(), rule.id, line.index, to)
        : moveActionRow(deps.script(), rule.id, line.index, to);
    if (edit === null) return;
    deps.commit(edit);
    focusLine(line.list, edit.at);
  };
  const lineDeps = {
    words: opened,
    menu: { frame: deps.frame, area: deps.area },
    seatChip: reading.names.seatChip,
    actions: lineActions,
    handle: {
      label: opened.handle,
      drop: dropLine,
      fits(line: LineView, to: number) {
        const rule = current();
        return (
          line.list === 'actions' || (rule !== undefined && movedConditions(rule, line.index, to) !== null)
        );
      },
      // The pause the editor writes stays the last condition.
      fixed: (line: LineView) => line.pause,
      carry(line: LineView | null) {
        const rule = drawn?.id;
        deps.carry(line === null || rule === undefined ? null : { rule, list: line.list, index: line.index });
      },
    },
    follow: {
      label: words.rules.slots.openPage,
      run(line: LineView, field: string, from: HTMLButtonElement) {
        // The way back gives the keyboard to the button, else to the slot beside it.
        const keys = [
          lineKey(line.list, line.index, `lead:${field}`),
          lineKey(line.list, line.index, `slot:${field}`),
        ];
        const target = targetOf(line, field, from, null, false, keys);
        return target !== undefined && deps.followSlot(target);
      },
    },
    showOnMap: {
      words: words.shell,
      at: (line: LineView, field: string) => deps.shower(line.stored(field)),
    },
    family(line: LineView, from: HTMLButtonElement) {
      if (line.family === undefined) return;
      const keys = [lineKey(line.list, line.index, OPTIONS_CONTROL)];
      const target = targetOf(line, KIND_FIELD, from, null, false, keys);
      if (target !== undefined) deps.openSlot({ ...target, noun: opened.families[line.family] });
    },
    lineTool: {
      glyph: THING_GLYPH.route,
      label: opened.marchChain.tool,
      shows(line: LineView) {
        const id = drawn?.id;
        return id !== undefined && line.list === 'actions' && startsMarchChain(deps.script(), id, line.index);
      },
      run(line: LineView) {
        const id = drawn?.id;
        if (id !== undefined) deps.mergeMarches(id, line.index);
      },
    },
    duplicate: {
      label: opened.duplicateLine,
      refused(line: LineView) {
        const rule = current();
        return rule === undefined || lineCopyRefused(rule, line.list, line.index) === null
          ? null
          : opened.duplicateTime;
      },
      run: copyLine,
    },
  };
  const addButton = (list: LineList, text: string): HTMLButtonElement => {
    const control = button('on-button', GLYPH.plus);
    control.dataset.focus = `${list}:add`;
    control.append(text);
    control.addEventListener('click', () => {
      if (drawn !== null) deps.pick(drawn.id, list);
    });
    return control;
  };

  const conditionLead = element('div', 'editor-rule__lead');
  const conditionText = element('span', '');
  const require = dropdownControl<Rule['require']>({
    label: opened.requireLabel,
    className: 'on-res-select',
    entries: RULE_REQUIREMENTS.map((id) => ({ id, label: opened.requires[id] })),
    active: 'all',
    onPick: (choice) => {
      const rule = current();
      if (rule !== undefined) deps.commitPaced(setRequire(deps.script(), rule.id, choice), rule.id);
    },
  });
  require.button.dataset.focus = STATE_KEYS.require;
  require.root.classList.add('editor-rule__require');
  conditionLead.append(conditionText, require.root);
  const conditionList = createLineList(lineDeps);
  const conditionAdd = element('div', 'editor-rule__add');
  const pauseChip = button('editor-option');
  pauseChip.dataset.focus = 'pause';
  write(pauseChip, opened.addPause);
  setTip(pauseChip, opened.addPauseTip);
  pauseChip.addEventListener('click', () => {
    const rule = current();
    if (rule === undefined) return;
    deps.commitPaced(addPause(deps.script(), rule.id), rule.id);
    // The keyboard goes to the pause written, the first condition that was not there.
    const after = current()?.conditions ?? [];
    const added = after.findIndex((each, at) => each !== rule.conditions[at]);
    if (added >= 0) focusLine('conditions', added);
  });
  conditionAdd.append(addButton('conditions', opened.addCondition), pauseChip);

  const actionLead = element('div', 'editor-rule__lead');
  const actionList = createLineList(lineDeps);
  const actionAdd = element('div', 'editor-rule__add');
  actionAdd.append(addButton('actions', opened.addAction));

  const travel = createTravelCounters({
    words,
    model: deps.model,
    reading,
    script: deps.script,
    commit: deps.commit,
    focusAction: (at) => focusLine('actions', at),
  });

  function drawConditions(rule: Rule, lines: readonly LineView[], situation: RuleSituation) {
    const lead =
      lines.length > 0
        ? opened.when
        : firesAtStart(rule, situation)
          ? opened.atStart
          : rule.active
            ? opened.atStartAndOnSwitch
            : opened.onSwitch;
    write(conditionText, lead);
    // One condition reads „Gdy:” alone, unless none of the conditions must hold.
    setHidden(require.root, lines.length < REQUIRE_FROM && rule.require !== 'none');
    require.setActive(rule.require);
    conditionList.update(lines);
    // A pause paces only where every condition must hold.
    setHidden(pauseChip, !(rule.require === 'all' && repeatsUnpaced(rule)));
  }

  function drawActions(lines: readonly LineView[]) {
    write(actionLead, lines.length === 0 ? reading.context.vocabulary.rule.empty : opened.inOrder);
    actionList.update(lines);
  }

  // ---------- the parts, drawn once ----------
  const head = createRuleHead(deps, current, root);
  const remarks = createRemarks({
    words,
    context: reading.context,
    outOfPlay: deps.outOfPlay,
    land(key) {
      if (focusKey(key)) flash(document.activeElement);
    },
  });
  const objectives = createObjectives(deps, current);
  const ruleSeats = createRuleSeats(deps, current);
  const links = createLinks(deps);
  root.append(
    ...head.elements,
    remarks.element,
    sectionHeading(opened.conditions),
    conditionLead,
    conditionList.element,
    conditionAdd,
    sectionHeading(opened.actions),
    actionLead,
    actionList.element,
    travel.element,
    actionAdd,
    ...ruleSeats.elements,
    ...objectives.elements,
    links.element,
  );

  function draw(rule: Rule, run: number, fresh: boolean, checks: readonly string[]) {
    const situation = index.situation(rule.id);
    const conditions = conditionLines(rule, situation, reading.context);
    const actions = actionLines(rule, situation, reading.context, deps.equipment);
    const folder = deps.script().folders.find((each) => each.rules.includes(rule));
    const place = { run, first: folder?.rules[0] === rule, last: folder?.rules.at(-1) === rule };
    head.update(rule, place, reading.sentence(rule), fresh);
    remarks.update(rule, [...conditions, ...actions], checks);
    drawConditions(rule, conditions, situation);
    drawActions(actions);
    travel.update(rule.id);
    ruleSeats.update(rule);
    objectives.update(rule);
    links.update(rule.id);
  }

  /** The keyboard on the first control of line `at` of `list`, the line in view and outlined. */
  function focusLine(list: LineList, at: number, field: string | null = null): void {
    const line = withData('line', lineKey(list, at, 'line'));
    // The control of the field that changed: a slot, a flip, else the options that hold it, else the
    // line's first control.
    const keys =
      field === null
        ? []
        : [
            ...['slot', 'flip'].map((kind) => lineKey(list, at, `${kind}:${field}`)),
            lineKey(list, at, OPTIONS_CONTROL),
          ];
    const own = keys.map((key) => withData('focus', key)).find((found) => found !== null) ?? null;
    const first = own ?? line?.querySelector<HTMLElement>('[data-focus]') ?? null;
    first?.focus({ preventScroll: true });
    line?.scrollIntoView({ block: 'nearest' });
    flash(line);
  }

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

  return {
    element: root,
    show(id, checks) {
      const from = [...deps.documents(), ...checks];
      const same = drawn?.id === id;
      if (
        same &&
        drawn !== null &&
        drawn.from.length === from.length &&
        drawn.from.every((it, at) => it === from[at])
      )
        return;
      const found = index.rule(id);
      if (found === undefined) return;
      const focused =
        document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
          ? (document.activeElement.dataset.focus ?? null)
          : null;
      drawn = { id, from };
      if (!same) clearNotes(root);
      draw(found.rule, found.run, !same, checks);
      // A control drawn anew takes back the keyboard its earlier self had.
      if (same && focused !== null && !root.contains(document.activeElement) && !focusKey(focused))
        refocus(focused);
    },
    focusName: () => head.focusName(),
    options: () => conditionList.options() ?? actionList.options(),
    focusLine,
    focusControl(key) {
      if (focusKey(key)) flash(document.activeElement);
      else head.focusName();
    },
    dispose() {
      lit.dispose();
    },
  };
}
