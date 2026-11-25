import type { StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';

/**
 * The one slot of the status bar that answers "where did I come from" (UI.md "Toasts and the trail"):
 * a bold label, the way back and a close button. A new entry replaces the old one; the trail leaves
 * when the author takes the way back, closes it, or reaches its origin stage by any other way.
 */
export interface Trail {
  show(text: string, origin: StageId): void;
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
  const back = button('editor-trail__back');
  const close = button('editor-trail__close', GLYPH.close);
  close.setAttribute('aria-label', words.trailClose);
  setTip(close, words.trailClose);
  slot.append(label, back, close);
  let origin: StageId | null = null;
  const clear = (): void => {
    origin = null;
    setHidden(slot, true);
  };
  back.addEventListener('click', () => {
    if (origin !== null) openStage(origin);
  });
  close.addEventListener('click', clear);
  clear();
  return {
    element: slot,
    show(text, from) {
      origin = from;
      write(label, text);
      write(back, formatMessage(words.trailBack, { stage: stageName(from) }));
      setHidden(slot, false);
    },
    stageOpened(stage) {
      if (stage === origin) clear();
    },
  };
}
