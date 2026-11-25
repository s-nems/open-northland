import { STAGES, type StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setAttribute, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { MarkState, StageMark } from './marks.js';

const NEXT_KEY = 'ArrowRight';
const PREVIOUS_KEY = 'ArrowLeft';

/** Show a state on a mark: a ring, a tick, or the count in a square or a seal. */
export function paintMark(mark: HTMLElement, state: MarkState, count: string): void {
  if (mark.dataset.state === state && mark.textContent === count) return;
  mark.dataset.state = state;
  // Replaces a tick's glyph too, which a text write that finds no text to change would keep.
  if (state === 'started') mark.innerHTML = GLYPH.check;
  else mark.textContent = count;
}

export interface StageTabs {
  readonly element: HTMLElement;
  /** Select `stage` and show every stage's mark. */
  update(stage: StageId, markOf: (stage: StageId) => StageMark): void;
}

/**
 * The six stages in working order, one tab stop walked with the arrows (UI.md "Keyboard"); each tab
 * carries its stage's mark and a tooltip naming the state.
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
  row.addEventListener('keydown', (event) => {
    const step = event.key === NEXT_KEY ? 1 : event.key === PREVIOUS_KEY ? -1 : 0;
    if (step === 0) return;
    // The arrows walk the tabs here, not the map.
    event.preventDefault();
    const current = tabs.findIndex(({ tab }) => tab.getAttribute('aria-selected') === 'true');
    const next = tabs[(current + step + tabs.length) % tabs.length];
    if (next === undefined) return;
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
