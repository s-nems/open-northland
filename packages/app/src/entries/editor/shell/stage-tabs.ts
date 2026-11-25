import { STAGES, type StageId } from '@open-northland/editor/model';
import { button, element, setAttribute, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { keyboardFocusWithin } from './keys.js';
import { paintMark, type StageMark } from './marks.js';

/** The tab an arrow steps to, and the keys to the first and the last tab. */
const STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };
const FIRST_KEY = 'Home';
const LAST_KEY = 'End';

export interface StageTabs {
  readonly element: HTMLElement;
  /** Select `stage` and show every stage's mark. */
  update(stage: StageId, markOf: (stage: StageId) => StageMark): void;
}

/**
 * The six stages in working order, one tab stop walked with the arrows, Home and End (UI.md
 * "Keyboard"); each tab carries its stage's mark and a tooltip naming the state.
 */
export function createStageTabs(words: EditorMessages, onPick: (stage: StageId) => void): StageTabs {
  const row = element('nav', 'on-tabs editor-stages');
  row.setAttribute('role', 'tablist');
  row.setAttribute('aria-label', words.shell.stagesLabel);
  const tabs = STAGES.map((stage) => {
    const tab = button('on-tab editor-stages__tab');
    tab.setAttribute('role', 'tab');
    const mark = element('span', 'editor-mark');
    const name = element('span', '');
    write(name, words[stage].name);
    tab.append(mark, name);
    tab.addEventListener('click', () => onPick(stage));
    row.append(tab);
    return { stage, tab, mark };
  });
  // A tab the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(row);
  row.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const current = tabs.findIndex(({ tab }) => tab.getAttribute('aria-selected') === 'true');
    const step = STEP_KEYS[event.key];
    const index =
      event.key === FIRST_KEY
        ? 0
        : event.key === LAST_KEY
          ? tabs.length - 1
          : step === undefined
            ? null
            : (current + step + tabs.length) % tabs.length;
    const next = index === null ? undefined : tabs[index];
    if (next === undefined) return;
    event.preventDefault();
    onPick(next.stage);
    next.tab.focus();
  });
  return {
    element: row,
    update(selected, markOf) {
      for (const { stage, tab, mark } of tabs) {
        const chosen = stage === selected;
        setAttribute(tab, 'aria-selected', String(chosen));
        setAttribute(tab, 'tabindex', chosen ? '0' : '-1');
        const { state, count } = markOf(stage);
        paintMark(mark, state, count > 0 ? String(count) : '');
        const tip = formatMessage(count > 0 ? words.shell.stageTipCount : words.shell.stageTip, {
          stage: words[stage].name,
          state: words.shell.stageState[state],
          count,
        });
        setAttribute(tab, 'aria-label', tip);
        setTip(tab, tip);
      }
    },
  };
}
