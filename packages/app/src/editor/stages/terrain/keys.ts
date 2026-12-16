import { isFieldKey } from '@open-northland/ui/hotkeys';
import { brushStepOf, CLIPBOARD_LETTERS, letterOf } from '../../shell/keys.js';
import type { MapFree } from './stage.js';
import { TOOL_IDS, TOOL_LETTERS, type ToolId } from './tools.js';

export interface StageKeysDeps {
  readonly free: MapFree;
  readonly tool: () => ToolId;
  readonly choose: (tool: ToolId) => void;
  /** „Wklej” of „Zaznacz”. */
  readonly paste: () => void;
  readonly sized: () => boolean;
  readonly resize: (direction: 1 | -1) => void;
}

/** Each tool's letter, once while it is held, and the brush size keys; Ctrl + V from any tool picks
 *  „Zaznacz” and pastes. */
export function listenStageKeys(deps: StageKeysDeps, signal: AbortSignal): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!deps.free() || event.isComposing || event.altKey || isFieldKey(event)) return;
      // A dialog of the stage keeps its keys: a letter on its controls chooses no tool.
      if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
      if (event.ctrlKey || event.metaKey) {
        if (letterOf(event) !== CLIPBOARD_LETTERS.paste || event.shiftKey || deps.tool() === 'select') return;
        event.preventDefault();
        deps.choose('select');
        deps.paste();
        return;
      }
      const step = brushStepOf(event);
      if (step !== null && deps.sized()) {
        event.preventDefault();
        deps.resize(step);
        return;
      }
      // A held letter chooses its tool once.
      if (event.shiftKey || event.repeat) return;
      const letter = letterOf(event);
      const tool = TOOL_IDS.find((id) => TOOL_LETTERS[id] === letter);
      if (tool === undefined) return;
      event.preventDefault();
      deps.choose(tool);
    },
    { signal },
  );
}
