import { STAGES, type StageId } from '@open-northland/editor/model';
import { button, element, setAttribute, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { keyboardFocusWithin, rowWalk } from '../../controls/walk.js';
import { FIRST_STAGE_DIGIT } from '../keys.js';
import { paintMark, type StageMark } from '../marks.js';

export interface StageTabs {
  readonly element: HTMLElement;
  /** Select `stage` and show every stage's mark. */
  update(stage: StageId, markOf: (stage: StageId) => StageMark): void;
  /** Says on the selected tab whether its panel is folded away, which a click on it toggles. */
  setFolded(folded: boolean): void;
  /** Hand the keyboard to the selected stage's tab. */
  focusSelected(): void;
}

/**
 * The six stages in working order, one tab stop walked with the arrows, Home and End; each tab carries its
 * stage's mark and a tooltip naming the digit that opens it and the state; the selected tab's also says
 * that a click on it folds the panel away or shows it again.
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
  // A tab the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(row);
  row.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const current = tabs.findIndex(({ tab }) => tab.getAttribute('aria-selected') === 'true');
    const index = rowWalk(event.key, current, tabs.length);
    const next = index === null ? undefined : tabs[index];
    if (next === undefined) return;
    event.preventDefault();
    onPick(next.stage);
    next.tab.focus();
  });
  let shown: { readonly selected: StageId; readonly markOf: (stage: StageId) => StageMark } | null = null;
  let folded = false;
  const paint = (selected: StageId, markOf: (stage: StageId) => StageMark): void => {
    for (const [index, { stage, tab, mark }] of tabs.entries()) {
      const chosen = stage === selected;
      setAttribute(tab, 'aria-selected', String(chosen));
      setAttribute(tab, 'tabindex', chosen ? '0' : '-1');
      if (chosen) setAttribute(tab, 'aria-expanded', String(!folded));
      else tab.removeAttribute('aria-expanded');
      const { state, count } = markOf(stage);
      paintMark(mark, state, count > 0 ? String(count) : '');
      const named = formatMessage(count > 0 ? words.shell.stageTipCount : words.shell.stageTip, {
        stage: words[stage].name,
        key: index + FIRST_STAGE_DIGIT,
        state: words.shell.stageState[state],
        count,
      });
      const tip = chosen
        ? formatMessage(folded ? words.shell.stageTipFolded : words.shell.stageTipOpen, { tip: named })
        : named;
      setAttribute(tab, 'aria-label', tip);
      setTip(tab, tip);
    }
  };
  return {
    element: row,
    update(selected, markOf) {
      shown = { selected, markOf };
      paint(selected, markOf);
    },
    setFolded(next) {
      folded = next;
      if (shown !== null) paint(shown.selected, shown.markOf);
    },
    focusSelected() {
      tabs
        .find(({ tab }) => tab.getAttribute('aria-selected') === 'true')
        ?.tab.focus({ preventScroll: true });
    },
  };
}
