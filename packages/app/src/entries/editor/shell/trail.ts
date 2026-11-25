import type { StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';

/** A step the trail offers before its way back, such as the Check walk's „Następny”. */
export interface TrailStep {
  readonly label: string;
  /** Names the key that does the same. */
  readonly tip: string;
  readonly run: () => void;
}

/** What an entry offers besides the way back named after its origin stage. */
export interface TrailWays {
  readonly steps: readonly TrailStep[];
  /** The way back's own name, such as „Wróć do listy”. */
  readonly back: string;
}

/**
 * The one slot of the status bar that answers "where did I come from" (UI.md "Toasts and the trail"):
 * a bold label, optional steps, the way back and a close button. A new entry replaces the old one; the
 * trail leaves when the author takes the way back, closes it, or reaches its origin stage by any other
 * way.
 */
export interface Trail {
  show(text: string, origin: StageId, ways?: TrailWays): void;
  /** The author is on `stage` now. */
  stageOpened(stage: StageId): void;
  readonly element: HTMLElement;
}

export function createTrail(
  words: EditorMessages['shell'],
  stageName: (stage: StageId) => string,
  openStage: (stage: StageId) => void,
): Trail {
  const slot = element('div', 'editor-trail');
  slot.setAttribute('role', 'navigation');
  slot.setAttribute('aria-label', words.trailLabel);
  const label = element('span', 'editor-trail__text');
  const steps = element('span', 'editor-trail__steps');
  const back = button('editor-trail__way');
  const close = button('editor-trail__close', GLYPH.close);
  close.setAttribute('aria-label', words.trailClose);
  setTip(close, words.trailClose);
  slot.append(label, steps, back, close);
  let origin: StageId | null = null;
  const clear = (): void => {
    origin = null;
    steps.replaceChildren();
    setHidden(slot, true);
  };
  back.addEventListener('click', () => {
    if (origin !== null) openStage(origin);
  });
  close.addEventListener('click', clear);
  clear();
  return {
    element: slot,
    show(text, from, ways) {
      origin = from;
      write(label, text);
      steps.replaceChildren(
        ...(ways?.steps ?? []).map(({ label: name, tip, run }) => {
          const step = button('editor-trail__way');
          write(step, name);
          setTip(step, tip);
          step.addEventListener('click', run);
          return step;
        }),
      );
      write(back, ways?.back ?? formatMessage(words.trailBack, { stage: stageName(from) }));
      setHidden(slot, false);
    },
    stageOpened(stage) {
      if (stage === origin) clear();
    },
  };
}
