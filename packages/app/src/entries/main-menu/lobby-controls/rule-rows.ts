import { segControl } from '@open-northland/client-shell/settings/controls';
import {
  type BooleanRuleText,
  type FactorRuleText,
  factorLabel,
  type RuleText,
  STANDARD_FACTOR,
} from '../../../view/match-rules/readout.js';
import { ruleChoiceState } from './rules-state.js';
import { selectControl, showChoiceDetail } from './select.js';
import { switchRow } from './switch-row.js';

let ruleIds = 0;

/** The lobby's label-and-control row, which every rule in the advanced window stands in. */
const OPTION_ROW_CLASS = 'main-menu__lobby-option-row';

export interface Choice<T> extends RuleText {
  readonly value: T;
}

/** A rule's detail as its row's tip on hover and keyboard focus, and as its controls' description. */
function describeRow(row: HTMLElement, detail: string | undefined): void {
  if (detail === undefined) return;
  row.classList.add('main-menu__tip-host');
  row.dataset.tip = detail;
  for (const control of row.querySelectorAll('button, input'))
    control.setAttribute('aria-description', detail);
}

/** Greys a rule out that plays no part while another rule is off; it keeps its value. */
export function setInert(elements: readonly HTMLElement[], inert: boolean): void {
  for (const element of elements) {
    element.toggleAttribute('inert', inert);
    element.classList.toggle('is-inert', inert);
  }
}

/** The value a read-only viewer reads in place of a row's control, shown under `.is-readonly`; a
 *  `changed` row is a rule the standard game plays otherwise. */
function readout(row: HTMLElement): (text: string, changed: boolean) => void {
  const value = document.createElement('span');
  value.className = 'main-menu__rule-value';
  row.append(value);
  return (text, changed) => {
    value.textContent = text;
    row.classList.toggle('is-changed', changed);
  };
}

/** How a screen shows its dropdown rules and the rules a map can keep at its own. */
export interface RuleRowLook {
  /** What a rule kept at the world's own reads as; absent offers no such choice. */
  readonly inheritedLabel?: string;
  /** A dropdown rule's field on the card; absent stands it in the lobby's label-and-control row. */
  readonly fieldClassName?: string;
}

/** The rows a screen's {@link RuleRowLook} shapes: a dropdown rule and an on/off rule. */
export function ruleRows(look: RuleRowLook) {
  const inherited = look.inheritedLabel;
  /** A dropdown rule; the held choice's detail is its row's tip. */
  function select<T extends string | boolean | null>(
    label: string,
    choices: readonly Choice<T>[],
    change: (value: T) => void,
    placement: 'card' | 'advanced' = 'card',
  ) {
    const state = ruleChoiceState(
      choices.map((choice) => choice.value),
      change,
    );
    const control = selectControl(
      label,
      choices.map((choice) => ({ id: String(choice.value ?? ''), label: choice.label })),
      (id) => {
        const choice = choices.find((choice) => String(choice.value ?? '') === id);
        if (choice !== undefined) state.request(choice.value);
      },
      placement === 'advanced' ? OPTION_ROW_CLASS : (look.fieldClassName ?? OPTION_ROW_CLASS),
    );
    const show = readout(control.root);
    return {
      elements: [control.root],
      state,
      update(value: T, disabled: boolean, label?: string, changed = false): void {
        state.update(value, disabled);
        control.update(String(value ?? ''), disabled, label);
        const held = choices.find((choice) => choice.value === value);
        showChoiceDetail(control.root, held?.detail);
        show(held?.label ?? label ?? '', changed);
      },
    };
  }
  function booleanRule(
    text: BooleanRuleText,
    inheritable: boolean,
    change: (value: boolean | null) => void,
    placement: 'card' | 'advanced' = 'card',
  ) {
    const { detail } = text;
    const choices: Choice<boolean | null>[] = [
      { value: true, label: text.on, ...(detail === undefined ? {} : { detail }) },
      { value: false, label: text.off, ...(detail === undefined ? {} : { detail }) },
    ];
    if (inheritable && inherited !== undefined)
      choices.unshift({ value: null, label: inherited, ...(detail === undefined ? {} : { detail }) });
    const state = ruleChoiceState(
      choices.map((choice) => choice.value),
      change,
    );
    const { row, paint, pill } = switchRow(text.label, () => state.request(!state.value()));
    describeRow(row, detail);
    // Any rule can arrive as the world's own; the room shows it in a dropdown naming the map default.
    const fallback = inherited !== undefined ? select(text.label, choices, change, placement) : null;
    const show = readout(row);
    return {
      elements: [row, ...(fallback?.elements ?? [])],
      state,
      update(value: boolean | null, disabled: boolean, changed = false): void {
        state.update(value, disabled);
        paint(value === true, disabled);
        // A rule without a detail names its state in the pill's title.
        if (detail === undefined) pill.title = value === true ? text.on : text.off;
        show(value === true ? text.on : text.off, changed);
        if (fallback !== null) {
          row.hidden = value === null;
          fallback.update(value, disabled, value === null ? inherited : undefined);
          for (const element of fallback.elements) element.hidden = value !== null;
        }
      },
    };
  }
  return { select, booleanRule };
}

/** A compact multi-value rule: one row of label and segment strip. A choice's own detail is the tip
 *  while it is hovered or focused, else the rule's `detail`. */
export function segmentedRule<T extends string>(
  label: string,
  choices: readonly Choice<T>[],
  change: (value: T) => void,
  detail?: string,
) {
  const state = ruleChoiceState<T | null>(
    choices.map((choice) => choice.value),
    (value) => {
      if (value !== null) change(value);
    },
  );
  const title = document.createElement('span');
  const name = document.createElement('span');
  name.id = `lobby-rule-${++ruleIds}`;
  name.textContent = label;
  title.append(name);
  const segments = segControl<string>(
    choices.map((choice) => ({ id: choice.value, label: choice.label })),
    '',
    (id) => {
      const choice = choices.find((choice) => choice.value === id);
      if (choice !== undefined) state.request(choice.value);
    },
  );
  segments.root.classList.add('main-menu__lobby-map');
  segments.root.setAttribute('role', 'group');
  segments.root.setAttribute('aria-labelledby', name.id);
  const row = detailTipRow(title, segments.root, choices, detail);
  if (detail !== undefined) segments.root.setAttribute('aria-description', detail);
  const show = readout(row);
  return {
    elements: [row],
    state,
    /** `unlisted` is read in place of a value no segment stands for. */
    update(value: T | null, disabled: boolean, changed = false, unlisted = ''): void {
      state.update(value, disabled);
      show(choices.find((choice) => choice.value === value)?.label ?? unlisted, changed);
      segments.setActive(value ?? '');
      for (const button of segments.root.querySelectorAll('button')) button.disabled = disabled;
    },
  };
}

/** A label beside a control, the row a percent or a limit rule stands in. */
export function controlRow(text: { readonly label: string; readonly detail: string }, control: HTMLElement) {
  const row = document.createElement('div');
  row.className = OPTION_ROW_CLASS;
  row.append(document.createElement('span'), control);
  row.firstElementChild?.append(text.label);
  describeRow(row, text.detail);
  return { row, show: readout(row) };
}

/** A segment strip over `offered` and the `standard` value, ascending; null stands for the standard.
 *  `label` names a value. */
export function stripRule<V extends number>(
  text: { readonly label: string; readonly detail: string },
  offered: readonly V[],
  standard: number,
  label: (value: number) => string,
  change: (value: V | null) => void,
) {
  const id = (value: V | null): string => String(value ?? standard);
  const ordered = [null, ...offered].sort((a, b) => (a ?? standard) - (b ?? standard));
  const choices: Choice<string>[] = ordered.map((value) => ({
    value: id(value),
    label: label(value ?? standard),
  }));
  const control = segmentedRule(
    text.label,
    choices,
    (picked) => change(offered.find((value) => id(value) === picked) ?? null),
    text.detail,
  );
  return {
    elements: control.elements,
    claim: (value: V | null): boolean => control.state.claim(id(value)),
    update(value: V | null, disabled: boolean, changed: boolean): void {
      control.update(id(value), disabled, changed);
    },
  };
}

/** A multiplier rule: one segment per factor, the standard one for null, the content's own amounts. */
export function factorRule<F extends number>(
  text: FactorRuleText,
  factors: readonly F[],
  change: (factor: F | null) => void,
) {
  return stripRule(text, factors, STANDARD_FACTOR, (factor) => factorLabel(text, factor), change);
}

/** The hovered or focused segment's detail in the shared menu bubble, else the rule's: the segment
 *  strip clips its own overflow, so the row hosts it. */
function detailTipRow(
  label: HTMLElement,
  segments: HTMLElement,
  choices: readonly RuleText[],
  ruleDetail: string | undefined,
): HTMLDivElement {
  const host = document.createElement('div');
  host.className = 'main-menu__lobby-option-row main-menu__lobby-map-field main-menu__tip-host';
  host.append(label, segments);
  const buttons = [...segments.querySelectorAll('button')];
  const tip = (detail: string | undefined): void => {
    if (detail === undefined) delete host.dataset.tip;
    else host.dataset.tip = detail;
  };
  const show = (event: Event): void => {
    const index = event.target instanceof HTMLButtonElement ? buttons.indexOf(event.target) : -1;
    tip((index === -1 ? undefined : choices[index]?.detail) ?? ruleDetail);
  };
  const hide = (): void => tip(ruleDetail);
  tip(ruleDetail);
  host.addEventListener('mouseover', show);
  host.addEventListener('focusin', show);
  host.addEventListener('mouseleave', hide);
  host.addEventListener('focusout', hide);
  return host;
}
