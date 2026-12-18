import { formatMessage } from '@open-northland/i18n';
import type { Button, Question, ScriptDocument } from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { createSegmented } from '@open-northland/ui/parts/segmented';
import type { EditorMessages } from '../../../i18n/index.js';
import type { ThingTab } from '../things/tab.js';
import './actions.css';

/** The parts of the „Akcje” tab, in the order its switch offers them. */
export const ACTIONS_PARTS = ['buttons', 'questions'] as const;
export type ActionsPart = (typeof ACTIONS_PARTS)[number];

/** The lists of the „Akcje” tab, one per part. */
export interface ActionsParts {
  readonly buttons: ThingTab<Button>;
  readonly questions: ThingTab<Question>;
}

export interface ActionsTabDeps {
  readonly words: EditorMessages;
  readonly script: () => ScriptDocument;
  /** The author picked a part on the switch: the stage shows the tab again. */
  readonly picked: () => void;
}

/** The „Akcje” tab: the part its switch shows, whose list and form stand where a tab's do. */
export interface ActionsTab extends ThingTab<Button | Question> {
  /** Show part `part` once the tab draws. */
  choose(part: ActionsPart): void;
}

/**
 * The „Akcje” tab of the Reguły stage: a switch „Przyciski | Wybory” over the list of the part it
 * picks, each side with its count, and that part's form beside it. Each part keeps its own search,
 * „Dodaj” and chosen row; whatever opens a button or a question opens its part.
 */
export function createActionsTab(deps: ActionsTabDeps, parts: ActionsParts): ActionsTab {
  const own = deps.words.rules.buttons;
  const names: Readonly<Record<ActionsPart, string>> = {
    buttons: own.part,
    questions: deps.words.rules.questions.part,
  };
  let part: ActionsPart = 'buttons';
  const tabs: Readonly<Record<ActionsPart, ThingTab<unknown>>> = parts;
  const shownTab = (): ThingTab<Button | Question> => (part === 'buttons' ? parts.buttons : parts.questions);
  const switcher = createSegmented(ACTIONS_PARTS, own.parts, (picked) => {
    part = picked;
    deps.picked();
  });
  const head = element('div', 'editor-actions__parts');
  head.append(switcher.element);
  const list = element('div', 'editor-rules__panel editor-actions');
  list.append(head, parts.buttons.list, parts.questions.list);
  const detail = element('div', 'editor-actions__detail');
  detail.append(parts.buttons.detail, parts.questions.detail);

  /** A side of the switch: its part's name and how many things it lists. */
  const side = (of: ActionsPart, count: number) => ({
    label: formatMessage(own.partCount, { name: names[of], count }),
  });

  return {
    list,
    detail,
    choose(next) {
      part = next;
    },
    show(visible) {
      for (const each of ACTIONS_PARTS) {
        const on = visible && each === part;
        setHidden(tabs[each].list, !on);
        setHidden(tabs[each].detail, !on);
        tabs[each].show(on);
      }
      if (!visible) return;
      const script = deps.script();
      switcher.update(
        {
          buttons: side('buttons', script.buttons?.length ?? 0),
          questions: side('questions', script.questions?.length ?? 0),
        },
        part,
      );
    },
    chosen: () => shownTab().chosen(),
    open: (id) => parts.buttons.open(id) || parts.questions.open(id),
    travelled(before, now, mains, here, rule) {
      // The part shown answers first, so a step it changed lands where the author is.
      const order = part === 'buttons' ? ACTIONS_PARTS : [...ACTIONS_PARTS].reverse();
      return order.some((each) => tabs[each].travelled(before, now, mains, here && each === part, rule));
    },
    dialog: () => parts.buttons.dialog() ?? parts.questions.dialog(),
    dispose() {
      parts.buttons.dispose();
      parts.questions.dispose();
    },
  };
}
