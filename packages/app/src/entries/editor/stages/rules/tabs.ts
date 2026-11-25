import { button, element, setAttribute, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { keyboardFocusWithin } from '../../shell/keys.js';

/** The tabs of the stage's left column (UI.md "Reguły"), in their order. */
export const RULES_TABS = ['rules', 'places', 'groups', 'signals', 'addons'] as const;
export type RulesTab = (typeof RULES_TABS)[number];

const STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };

export interface RulesTabs {
  readonly element: HTMLElement;
  /** Select `tab` and show what each tab holds; null shows no count. */
  update(tab: RulesTab, counts: Readonly<Record<RulesTab, number | null>>): void;
}

/** The tab row, one tab stop walked with the arrows once the keyboard put the focus there. */
export function createRulesTabs(
  words: EditorMessages['rules']['list'],
  onPick: (tab: RulesTab) => void,
): RulesTabs {
  const row = element('nav', 'on-tabs editor-rules__tabs');
  row.setAttribute('role', 'tablist');
  row.setAttribute('aria-label', words.tabsLabel);
  let open: RulesTab = 'rules';
  const tabs = RULES_TABS.map((id) => {
    const control = button('on-tab');
    control.setAttribute('role', 'tab');
    const label = element('span', '');
    write(label, words.tabs[id]);
    const count = element('span', 'on-tab__count');
    control.append(label, count);
    control.addEventListener('click', () => onPick(id));
    row.append(control);
    return { id, control, count };
  });
  // A tab the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(row);
  row.addEventListener('keydown', (event) => {
    const step = STEP_KEYS[event.key];
    if (step === undefined || !keyboardFocused(event)) return;
    event.preventDefault();
    const next = tabs[(RULES_TABS.indexOf(open) + step + RULES_TABS.length) % RULES_TABS.length];
    if (next === undefined) return;
    onPick(next.id);
    next.control.focus();
  });
  return {
    element: row,
    update(tab, counts) {
      open = tab;
      for (const { id, control, count } of tabs) {
        const chosen = id === tab;
        setAttribute(control, 'aria-selected', String(chosen));
        setAttribute(control, 'tabindex', chosen ? '0' : '-1');
        const number = counts[id];
        write(count, number === null ? '' : String(number));
        setHidden(count, number === null);
      }
    },
  };
}
