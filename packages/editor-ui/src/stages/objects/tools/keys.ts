import { setSize } from '@open-northland/editor/objects';
import { isFieldKey } from '@open-northland/ui/hotkeys';
import { brushStepOf, CLIPBOARD_LETTERS, letterOf } from '../../../shell/keys.js';
import type { SelectTool } from '../select/select-tool.js';

/** The stage's tools, in their order, with their letters: the pointer first, which
 *  selects. */
export const TOOLS = [
  { id: 'pointer', key: 'Q' },
  { id: 'place', key: 'P' },
  { id: 'erase', key: 'E' },
  { id: 'tint', key: 'C' },
] as const;
export type ToolId = (typeof TOOLS)[number]['id'];
/** How „Postaw” places: one object a click, or a stroke of the brush. */
export const MODES = ['single', 'brush'] as const;
export type PlaceMode = (typeof MODES)[number];
/** The letters that take up „Postaw” placing singly and brushing, and that step to the next variant (with
 *  Shift, the one before). */
export const SINGLE_LETTER = 'p';
export const BRUSH_LETTER = 'b';
const VARIANT_LETTER = 'r';
export const VARIANT_KEY = 'R';
/** The keys that take the selection off the map. */
export const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);

export interface StageKeysDeps {
  /** Whether the stage is open and no popover or dialog holds the keys. */
  readonly listens: () => boolean;
  readonly tool: () => ToolId;
  readonly mode: () => PlaceMode;
  readonly chooseTool: (id: ToolId) => void;
  /** The pointer's selection and clipboard. */
  readonly selection: Pick<SelectTool, 'selected' | 'copy' | 'cut' | 'paste' | 'remove' | 'selectAll'>;
  readonly sized: () => boolean;
  readonly resizeBrush: (direction: 1 | -1) => void;
  readonly stepVariant: (by: 1 | -1) => void;
  readonly pickMode: (mode: PlaceMode) => void;
}

/**
 * Each tool's letter, and P and B the way „Postaw” places. R steps the variant single placing shows.
 * The brush size keys change the width of the brush of „Postaw”, „Gumka” or „Barwa”. Ctrl + C, X and D copy,
 * cut and duplicate the selection of the pointer; Ctrl + V and Ctrl + A from any tool take up the
 * pointer and paste or select every object of the map.
 */
export function listenStageKeys(deps: StageKeysDeps, signal: AbortSignal): void {
  const { selection } = deps;
  window.addEventListener(
    'keydown',
    (event) => {
      if (!deps.listens() || event.isComposing || event.altKey || isFieldKey(event)) return;
      // A question of the stage keeps its keys: Delete on its buttons asks no second one.
      if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
      const tool = deps.tool();
      if (event.ctrlKey || event.metaKey) {
        const letter = letterOf(event);
        const command = Object.entries(CLIPBOARD_LETTERS).find(([, key]) => key === letter)?.[0];
        if (event.shiftKey || event.repeat || event.defaultPrevented || command === undefined) return;
        // The browser's own Ctrl + D would bookmark the page.
        event.preventDefault();
        if (command === 'paste' || command === 'all') {
          if (tool !== 'pointer') deps.chooseTool('pointer');
          if (command === 'paste') selection.paste();
          else selection.selectAll();
        } else if (tool !== 'pointer') return;
        else if (command === 'copy') selection.copy();
        else if (command === 'cut') selection.cut();
        else if (selection.copy()) selection.paste();
        return;
      }
      const step = brushStepOf(event);
      if (deps.sized() && step !== null) {
        event.preventDefault();
        deps.resizeBrush(step);
        return;
      }
      if (tool === 'pointer' && setSize(selection.selected()) > 0 && REMOVE_KEYS.has(event.key)) {
        event.preventDefault();
        selection.remove();
        return;
      }
      const letter = letterOf(event);
      if (letter === VARIANT_LETTER && tool === 'place' && deps.mode() === 'single') {
        event.preventDefault();
        deps.stepVariant(event.shiftKey ? -1 : 1);
        return;
      }
      if (event.repeat || event.shiftKey) return;
      if (letter === SINGLE_LETTER || letter === BRUSH_LETTER) {
        event.preventDefault();
        deps.pickMode(letter === BRUSH_LETTER ? 'brush' : 'single');
        return;
      }
      const found = TOOLS.find(({ key }) => key.toLowerCase() === letter);
      if (found === undefined) return;
      event.preventDefault();
      deps.chooseTool(found.id);
    },
    { signal },
  );
}
