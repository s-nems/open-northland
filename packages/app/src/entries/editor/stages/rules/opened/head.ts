import { Label, type Rule, type RuleId, type ScriptDocument } from '@open-northland/data/map-format';
import {
  duplicateRule,
  moveRule,
  type PacedEdit,
  type ScriptEdit,
  setRepeat,
  setRule,
} from '@open-northland/editor/rules';
import { button, element, setDisabled, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../../hud/dom/parts/segmented.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { ARROWS } from './line-view.js';

/** The focus key of the name field. */
export const NAME_KEY = 'name';

/** What the header and the state row of the opened rule change and lead to. */
export interface HeadDeps {
  readonly words: EditorMessages;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit that may change the rule's pace, and say how it did. */
  readonly commitPaced: (edit: PacedEdit, rule: RuleId) => void;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
  /** Ask about deleting rule `id`. */
  readonly delete: (id: RuleId) => void;
}

function headButton(key: string, text: string): HTMLButtonElement {
  const control = button('on-button');
  control.dataset.focus = key;
  write(control, text);
  return control;
}

/**
 * The opened rule's header (UI.md "Opened rule"): its number in run order, the name field, „↑” „↓”
 * within its folder, „Powiel” and „Usuń”. Enter keeps a typed name, Esc leaves it as it was.
 */
export function ruleHeader(rule: Rule, run: number, deps: HeadDeps): HTMLElement {
  const opened = deps.words.rules.opened;
  const head = element('header', 'editor-rule__head');
  const number = element('span', 'editor-rule__number');
  write(number, formatMessage(deps.words.rules.list.number, { number: run + 1 }));
  setTip(number, opened.numberTip);
  const name = quietTextField(element('input', 'editor-rule__name'));
  name.value = rule.label ?? '';
  name.dataset.focus = NAME_KEY;
  if (Label.maxLength !== null) name.maxLength = Label.maxLength;
  name.setAttribute('aria-label', opened.label);
  setTip(name, opened.labelTip);
  name.addEventListener('change', () =>
    deps.commit(setRule(deps.script(), rule.id, { setting: 'label', value: name.value.trim() })),
  );
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') name.value = rule.label ?? '';
    if (event.key === 'Enter' || event.key === 'Escape') name.blur();
  });

  const folder = deps.script().folders.find((each) => each.rules.some((one) => one.id === rule.id));
  const at = folder?.rules.findIndex((one) => one.id === rule.id) ?? -1;
  const last = (folder?.rules.length ?? 0) - 1;
  const move = (key: 'up' | 'down', by: 1 | -1, edge: boolean, edgeTip: string): HTMLButtonElement => {
    const arrow = headButton(key, ARROWS[key]);
    arrow.setAttribute('aria-label', opened[key]);
    setTip(arrow, edge ? edgeTip : opened[key === 'up' ? 'upTip' : 'downTip']);
    setDisabled(arrow, edge);
    arrow.addEventListener('click', () => {
      if (edge || folder === undefined) return;
      deps.commit(moveRule(deps.script(), rule.id, { folder: folder.id, at: at + by }));
    });
    return arrow;
  };
  const duplicate = headButton('duplicate', opened.duplicate);
  setTip(duplicate, opened.duplicateTip);
  duplicate.addEventListener('click', () => {
    const edit = duplicateRule(deps.script(), rule.id);
    deps.commit(edit);
    deps.select(edit.rule);
  });
  const remove = headButton('delete', opened.delete);
  remove.addEventListener('click', () => deps.delete(rule.id));
  const tools = element('div', 'editor-rule__head-tools');
  tools.append(
    move('up', -1, at <= 0, opened.firstInFolder),
    move('down', 1, at >= last, opened.lastInFolder),
    duplicate,
    remove,
  );
  head.append(number, name, tools);
  return head;
}

/** The state row (UI.md "Opened rule"): „Włączona na starcie”, „Raz” / „Powtarzaj”, „Pomiń w grze”. */
export function stateRow(rule: Rule, deps: HeadDeps): HTMLElement {
  const opened = deps.words.rules.opened;
  const row = element('div', 'editor-rule__state');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', opened.stateLabel);
  const labelled = (text: string, control: HTMLElement): HTMLElement => {
    const item = element('label', 'editor-rule__switch');
    const caption = element('span', '');
    write(caption, text);
    item.append(caption, control);
    return item;
  };
  const active = createSwitch(opened.active, opened.activeTip, (on) =>
    deps.commit(setRule(deps.script(), rule.id, { setting: 'active', value: on })),
  );
  active.update(rule.active, true);
  active.element.dataset.focus = 'active';
  const repeat = createSegmented(['once', 'repeat'] as const, opened.repeatLabel, (pick) =>
    deps.commitPaced(setRepeat(deps.script(), rule.id, pick === 'repeat'), rule.id),
  );
  repeat.update(
    {
      once: { label: opened.once, tooltip: opened.onceTip },
      repeat: { label: opened.repeat, tooltip: opened.repeatTip },
    },
    rule.repeat === true ? 'repeat' : 'once',
  );
  repeat.element.classList.add('editor-rule__repeat');
  for (const [at, option] of [...repeat.element.querySelectorAll('button')].entries())
    option.dataset.focus = `repeat${at}`;
  const skip = createSwitch(opened.skip, opened.skipTip, (on) =>
    deps.commit(setRule(deps.script(), rule.id, { setting: 'skip', value: on })),
  );
  skip.update(rule.skip === true, true);
  skip.element.dataset.focus = 'skip';
  row.append(labelled(opened.active, active.element), repeat.element, labelled(opened.skip, skip.element));
  return row;
}
