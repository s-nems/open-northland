import type { StageId } from '@open-northland/editor/model';
import { button, element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { type DismissedHints, isHintStage } from './dismissed.js';

/**
 * The hint card of a side stage (UI.md "Map view"), top left of the map under the view bar: one first
 * step in a sentence and „Rozumiem”. It leaves for good once the author does what it says or presses
 * „Rozumiem”, and comes back only through „Pokaż wskazówki etapów” in the help.
 */
export interface HintCards {
  readonly element: HTMLElement;
  /** The map shows `stage`; `side` while it stands beside the stage's panel, not as a wide stage's pane. */
  show(stage: StageId, side: boolean): void;
  /** The author did what the card of `stage` says. */
  done(stage: StageId): void;
  /** Every card shows again. */
  showAgain(): void;
}

export function createHintCards(
  words: EditorMessages['help']['hint'],
  dismissed: DismissedHints,
  /** „Rozumiem” hid the card that held the keyboard, which goes on to the stage. */
  onDismissed: () => void,
): HintCards {
  const card = element('aside', 'editor-hint');
  card.setAttribute('aria-label', words.title);
  const title = element('p', 'editor-hint__title');
  write(title, words.title);
  const text = element('p', 'editor-hint__text');
  const dismiss = button('on-button editor-hint__dismiss');
  write(dismiss, words.dismiss);
  card.append(title, text, dismiss);
  let shown: { readonly stage: StageId; readonly side: boolean } | null = null;
  const update = (): void => {
    const stage = shown?.stage;
    const visible =
      shown?.side === true && stage !== undefined && isHintStage(stage) && !dismissed.has(stage);
    if (visible) write(text, words[stage]);
    setHidden(card, !visible);
  };
  const done = (stage: StageId): void => {
    if (!isHintStage(stage)) return;
    dismissed.dismiss(stage);
    update();
  };
  dismiss.addEventListener('click', () => {
    if (shown !== null) done(shown.stage);
    onDismissed();
  });
  return {
    element: card,
    show(stage, side) {
      shown = { stage, side };
      update();
    },
    done,
    showAgain() {
      dismissed.clear();
      update();
    },
  };
}
