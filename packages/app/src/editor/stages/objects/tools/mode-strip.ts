import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { walkStripWithArrows } from '../../../controls/walk.js';
import { BRUSH_LETTER, MODES, type PlaceMode, SINGLE_LETTER } from './keys.js';

/** The key of the strip, which finds it again. */
export const MODE_KEY = 'objects.mode';

/** „Pojedynczo” and „Pędzlem”: the way „Postaw” places. */
export interface ModeStrip {
  readonly element: HTMLElement;
  /** Light `mode`; `brushRefusal` says why the choice takes no brush, null where it takes one. */
  show(mode: PlaceMode, brushRefusal: string | null): void;
}

export function createModeStrip(
  words: EditorMessages['objects'],
  pick: (mode: PlaceMode) => void,
): ModeStrip {
  const modes = createSegmented(MODES, words.mode.label, pick);
  modes.element.classList.add('editor-objects__modes');
  modes.element.setAttribute(KEY_ATTRIBUTE, MODE_KEY);
  const syncKeys = walkStripWithArrows(modes.element);
  return {
    element: modes.element,
    show(mode, brushRefusal) {
      modes.update(
        {
          single: {
            label: words.mode.single,
            tooltip: formatMessage(words.mode.singleTip, { key: SINGLE_LETTER.toUpperCase() }),
          },
          brush:
            brushRefusal !== null
              ? { label: words.mode.brush, enabled: false, tooltip: brushRefusal }
              : {
                  label: words.mode.brush,
                  tooltip: formatMessage(words.mode.brushTip, { key: BRUSH_LETTER.toUpperCase() }),
                },
        },
        mode,
      );
      syncKeys();
    },
  };
}
