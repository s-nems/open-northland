import type { ProblemStage } from '@open-northland/editor/check';
import { STAGES, type StageId } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import { button, element, setAttribute, setTip, write } from '@open-northland/ui/parts/dom';
import { keyboardFocusWithin, rowWalk } from '../../controls/walk.js';
import type { EditorMessages } from '../../i18n/index.js';
import { isToolPanel, type PanelId } from '../frame/panels.js';
import { FIRST_STAGE_DIGIT } from '../keys.js';
import { paintMark, type StageMark } from '../marks.js';

export interface StageTabs {
  readonly element: HTMLElement;
  /** Select `stage` and show every marked tab's mark. */
  update(stage: PanelId, markOf: (stage: ProblemStage) => StageMark): void;
  /** Says on the selected tab whether its panel is folded away, which a click on it toggles. */
  setFolded(folded: boolean): void;
  /** Hand the keyboard to the selected stage's tab. */
  focusSelected(): void;
}

/**
 * The six stages in working order with the peoples, items and balancing panels left of the texts stage,
 * one tab stop walked with the arrows, Home and End; each tab carries its mark and a tooltip naming the
 * digit that opens a stage and its state; the selected tab's also says that a click on it folds the panel
 * away or shows it again.
 */
export function createStageTabs(words: EditorMessages, onPick: (panel: PanelId) => void): StageTabs {
  const row = element('nav', 'on-tabs editor-stages');
  row.setAttribute('role', 'tablist');
  row.setAttribute('aria-label', words.shell.stagesLabel);
  const order: readonly (StageId | 'peoples' | 'items' | 'balance')[] = STAGES.flatMap((stage) =>
    stage === 'texts' ? ['peoples' as const, 'items' as const, 'balance' as const, stage] : [stage],
  );
  const tabs = order.map((id) => {
    const tab = button('on-tab editor-stages__tab');
    tab.setAttribute('role', 'tab');
    const mark = element('span', 'editor-mark');
    const name = element('span', '');
    write(name, isToolPanel(id) ? words[id].title : words[id].name);
    tab.append(mark, name);
    tab.addEventListener('click', () => onPick(id));
    row.append(tab);
    return { id, tab, mark };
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
    onPick(next.id);
    next.tab.focus();
  });
  let shown: {
    readonly selected: PanelId;
    readonly markOf: (stage: ProblemStage) => StageMark;
  } | null = null;
  let folded = false;
  const paint = (selected: PanelId, markOf: (stage: ProblemStage) => StageMark): void => {
    const paintFor = (mark: HTMLElement, stage: ProblemStage): void => {
      const { state, count } = markOf(stage);
      paintMark(mark, state, count > 0 ? String(count) : '');
    };
    for (const { id, tab, mark } of tabs) {
      const chosen = id === selected;
      setAttribute(tab, 'aria-selected', String(chosen));
      setAttribute(tab, 'tabindex', chosen ? '0' : '-1');
      if (chosen) setAttribute(tab, 'aria-expanded', String(!folded));
      else tab.removeAttribute('aria-expanded');
      let named: string;
      if (isToolPanel(id)) {
        named = words[id].tip;
        paintFor(mark, id);
      } else {
        paintFor(mark, id);
        const { state, count } = markOf(id);
        const index = STAGES.indexOf(id);
        named = formatMessage(count > 0 ? words.shell.stageTipCount : words.shell.stageTip, {
          stage: words[id].name,
          key: index + FIRST_STAGE_DIGIT,
          state: words.shell.stageState[state],
          count,
        });
      }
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
