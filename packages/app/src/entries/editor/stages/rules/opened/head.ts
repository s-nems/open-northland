import { Label, type Rule, type RuleId, type ScriptDocument } from '@open-northland/data/map-format';
import {
  duplicateRule,
  moveRule,
  type PacedEdit,
  type ScriptEdit,
  setRepeat,
  setRule,
} from '@open-northland/editor/rules';
import { button, element, setDisabled, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../../hud/dom/parts/segmented.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { MOVE_ARROWS } from '../../../shell/glyphs.js';
import { showStored, writeStored } from '../../../shell/stored-text.js';

/** The focus key of the name field. */
export const NAME_KEY = 'name';
/** The focus keys of the state row's controls and of the select of how many conditions must hold. */
export const STATE_KEYS = {
  active: 'active',
  once: 'repeat0',
  repeat: 'repeat1',
  skip: 'skip',
  require: 'require',
} as const;
export type StateKey = (typeof STATE_KEYS)[keyof typeof STATE_KEYS];

/** What the head of the opened rule changes and leads to. */
export interface HeadDeps {
  readonly words: EditorMessages;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit that may change the rule's pace, and say how it did. */
  readonly commitPaced: (edit: PacedEdit, rule: RuleId) => void;
  /** After rule `copy` was made from rule `source`: open the copy. */
  readonly duplicated: (copy: RuleId, source: RuleId) => void;
  /** Ask about deleting rule `id`. */
  readonly delete: (id: RuleId) => void;
  /** A passing note at the bottom of the window. */
  readonly toast: (text: string) => void;
}

/** Where the rule stands in run order and in its folder. */
export interface RulePlace {
  readonly run: number;
  readonly first: boolean;
  readonly last: boolean;
}

/** The head of the opened rule, drawn once and kept up to date, so a press begun on it lands. */
export interface RuleHead {
  readonly elements: readonly HTMLElement[];
  /** Show `rule` at `place`; `opened` when it was not the rule shown before. */
  update(rule: Rule, place: RulePlace, sentence: string, opened: boolean): void;
  focusName(): void;
}

/**
 * The head of the opened rule: its number in run order, the name field, „↑” „↓”
 * within its folder, „Powiel” and „Usuń”; the state row; the whole sentence on parchment, folded to its
 * first rows while long, a rule „Pomiń w grze” saying so before it. Enter keeps a typed name and an
 * empty one keeps the name it had; Esc leaves the field as it was, the keyboard staying in the column.
 */
export function createRuleHead(
  deps: HeadDeps,
  current: () => Rule | undefined,
  column: HTMLElement,
): RuleHead {
  const opened = deps.words.rules.opened;
  let place: RulePlace = { run: 0, first: true, last: true };
  /** Run `edit` on the rule shown, if one is. */
  const onRule = (edit: (rule: Rule) => void): void => {
    const rule = current();
    if (rule !== undefined) edit(rule);
  };
  const act = (edit: (rule: Rule) => void) => () => onRule(edit);

  // ---------- header ----------
  const head = element('header', 'editor-rule__head');
  const number = element('span', 'editor-rule__number');
  setTip(number, opened.numberTip);
  const name = quietTextField(element('input', 'editor-textfield editor-rule__name'));
  name.placeholder = opened.labelPlaceholder;
  name.dataset.focus = NAME_KEY;
  if (Label.maxLength !== null) name.maxLength = Label.maxLength;
  name.setAttribute('aria-label', opened.label);
  setTip(name, opened.labelTip);
  const commitName = act((rule) => {
    const typed = name.value.trim();
    if (typed !== '' || rule.label === undefined)
      deps.commit(setRule(deps.script(), rule.id, { setting: 'label', value: typed }));
    writeStored(name, current()?.label ?? '');
  });
  name.addEventListener('change', commitName);
  name.addEventListener('keydown', (event) => {
    // An input method's Enter takes its candidate, not the name.
    if (event.isComposing) return;
    if (event.key === 'Enter') commitName();
    if (event.key !== 'Escape') return;
    writeStored(name, current()?.label ?? '');
    column.focus();
  });
  const control = (key: string, text: string): HTMLButtonElement => {
    const node = button('on-button');
    node.dataset.focus = key;
    write(node, text);
    return node;
  };
  const move = (key: 'up' | 'down', by: 1 | -1): HTMLButtonElement => {
    const arrow = control(key, MOVE_ARROWS[key]);
    arrow.setAttribute('aria-label', opened[key]);
    arrow.addEventListener(
      'click',
      act((rule) => {
        const folder = deps.script().folders.find((each) => each.rules.some((one) => one.id === rule.id));
        const at = folder?.rules.findIndex((one) => one.id === rule.id) ?? -1;
        if (folder === undefined || (by < 0 ? place.first : place.last)) return;
        deps.commit(moveRule(deps.script(), rule.id, { folder: folder.id, at: at + by }));
      }),
    );
    return arrow;
  };
  const up = move('up', -1);
  const down = move('down', 1);
  const duplicate = control('duplicate', opened.duplicate);
  setTip(duplicate, opened.duplicateTip);
  duplicate.addEventListener(
    'click',
    act((rule) => {
      const copy = duplicateRule(deps.script(), rule.id);
      if (copy.rule === null) {
        deps.toast(deps.words.shell.noFreeId);
        return;
      }
      const label =
        rule.label === undefined ? undefined : formatMessage(opened.copyName, { name: rule.label });
      // A name a copy cannot carry whole leaves the copy the source's name.
      const named =
        label === undefined || !Label.safeParse(label).success
          ? copy
          : {
              ...setRule(copy.script, copy.rule, { setting: 'label', value: label }),
              base: copy.base,
              step: copy.step,
            };
      deps.commit(named);
      deps.duplicated(copy.rule, rule.id);
    }),
  );
  const remove = control('delete', opened.delete);
  remove.addEventListener(
    'click',
    act((rule) => deps.delete(rule.id)),
  );
  const tools = element('div', 'editor-rule__head-tools');
  tools.append(up, down, duplicate, remove);
  head.append(number, name, tools);

  // ---------- state row ----------
  const row = element('div', 'editor-rule__state');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', opened.stateLabel);
  const labelled = (text: string, switchControl: HTMLElement): HTMLElement => {
    const item = element('label', 'editor-rule__switch');
    const caption = element('span', '');
    write(caption, text);
    item.append(caption, switchControl);
    return item;
  };
  const active = createSwitch(opened.active, opened.activeTip, (on) =>
    onRule((rule) => deps.commit(setRule(deps.script(), rule.id, { setting: 'active', value: on }))),
  );
  active.element.dataset.focus = STATE_KEYS.active;
  const repeat = createSegmented(['once', 'repeat'] as const, opened.repeatLabel, (pick) =>
    onRule((rule) => deps.commitPaced(setRepeat(deps.script(), rule.id, pick === 'repeat'), rule.id)),
  );
  repeat.element.classList.add('editor-rule__repeat');
  const [once, again] = repeat.element.querySelectorAll('button');
  if (once !== undefined) once.dataset.focus = STATE_KEYS.once;
  if (again !== undefined) again.dataset.focus = STATE_KEYS.repeat;
  const skip = createSwitch(opened.skip, opened.skipTip, (on) =>
    onRule((rule) => deps.commit(setRule(deps.script(), rule.id, { setting: 'skip', value: on }))),
  );
  skip.element.dataset.focus = STATE_KEYS.skip;
  row.append(labelled(opened.active, active.element), repeat.element, labelled(opened.skip, skip.element));

  // ---------- the sentence ----------
  const parchment = element('div', 'editor-rule__parchment');
  const sentence = element('p', 'editor-rule__sentence');
  const skipped = element('strong', 'editor-rule__skipped');
  write(skipped, opened.skippedNote);
  const words = element('span', 'editor-rule__words-all');
  sentence.append(skipped, words);
  const whole = button('editor-link editor-rule__whole');
  let folded = true;
  const fold = (): void => {
    sentence.dataset.folded = String(folded);
    write(whole, folded ? opened.showWhole : opened.foldWhole);
    // Only a sentence longer than its folded rows offers to unfold, which needs the laid-out page.
    requestAnimationFrame(() => setHidden(whole, folded && sentence.scrollHeight <= sentence.clientHeight));
  };
  whole.addEventListener('click', () => {
    folded = !folded;
    fold();
  });
  parchment.append(sentence, whole);

  return {
    elements: [head, row, parchment],
    update(rule, at, text, fresh) {
      place = at;
      write(number, formatMessage(deps.words.rules.list.number, { number: at.run + 1 }));
      if (fresh) writeStored(name, rule.label ?? '');
      else showStored(name, rule.label ?? '');
      setDisabled(up, at.first);
      setTip(up, at.first ? opened.firstInFolder : opened.upTip);
      setDisabled(down, at.last);
      setTip(down, at.last ? opened.lastInFolder : opened.downTip);
      active.update(rule.active, true);
      repeat.update(
        {
          once: { label: opened.once, tooltip: opened.onceTip },
          repeat: { label: opened.repeat, tooltip: opened.repeatTip },
        },
        rule.repeat === true ? 'repeat' : 'once',
      );
      skip.update(rule.skip === true, true);
      const left = rule.skip === true;
      setHidden(skipped, !left);
      sentence.dataset.skipped = String(left);
      write(words, left ? ` ${text}` : text);
      if (fresh) folded = true;
      fold();
    },
    focusName() {
      name.focus();
      name.select();
    },
  };
}
