import { isFieldKey } from '../../../../hud/hotkeys.js';
import { brushStepOf, letterOf } from '../../shell/keys.js';
import { TOOL_IDS, TOOL_LETTERS, type ToolId } from './tools.js';

const PASTE_LETTER = 'v';

export interface StageKeysDeps {
  /** Whether the stage is open. */
  readonly open: () => boolean;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
  /** Whether the map waits for a pick. */
  readonly armed: () => boolean;
  readonly tool: () => ToolId;
  readonly choose: (tool: ToolId) => void;
  /** „Wklej” of „Zaznacz”. */
  readonly paste: () => void;
  /** Whether the tool has a size to step. */
  readonly sized: () => boolean;
  /** One step of that size, larger (1) or smaller (-1). */
  readonly resize: (direction: 1 | -1) => void;
}

/** Each tool's letter, once while it is held, and the brush size keys; Ctrl + V from any tool picks
 *  „Zaznacz” and pastes. */
export function listenStageKeys(deps: StageKeysDeps, signal: AbortSignal): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!deps.open() || event.isComposing || event.altKey) return;
      if (isFieldKey(event) || deps.busy() || deps.armed()) return;
      // A dialog of the stage keeps its keys: a letter on its controls chooses no tool.
      if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
      if (event.ctrlKey || event.metaKey) {
        if (letterOf(event) !== PASTE_LETTER || event.shiftKey || deps.tool() === 'select') return;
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
