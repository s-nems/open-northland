import { setSize } from '@open-northland/editor/objects';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import { brushStepOf, letterOf } from '../../shell/keys.js';
import type { SelectTool } from './select/select-tool.js';

/** The stage's tools, in their order, with their letters: the pointer first, which
 *  selects. */
export const TOOLS = [
  { id: 'pointer', key: 'Q' },
  { id: 'place', key: 'P' },
  { id: 'erase', key: 'E' },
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
/** The keys that take the selection off the map, and the letters of the pointer's keys with Ctrl or
 *  Cmd: the clipboard's, the duplicate's and the whole map's. */
export const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);
export const SELECTION_LETTERS = { copy: 'c', cut: 'x', paste: 'v', duplicate: 'd', all: 'a' } as const;

export interface StageKeysDeps {
  /** Whether the stage is open. */
  readonly open: () => boolean;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
  readonly tool: () => ToolId;
  readonly mode: () => PlaceMode;
  readonly chooseTool: (id: ToolId) => void;
  /** The pointer's selection and clipboard. */
  readonly selection: Pick<SelectTool, 'selected' | 'copy' | 'paste' | 'remove' | 'selectAll'>;
  /** Whether the tool has a brush whose size steps. */
  readonly sized: () => boolean;
  readonly resizeBrush: (direction: 1 | -1) => void;
  /** R steps to the next variant single placing shows, Shift + R to the one before. */
  readonly stepVariant: (by: 1 | -1) => void;
  /** „Postaw” places as `mode` says from now on, taken up. */
  readonly pickMode: (mode: PlaceMode) => void;
}

/**
 * Each tool's letter, and P and B the way „Postaw” places. R steps the variant single placing shows.
 * The brush size keys change the width of the brush of „Postaw” or „Gumka”. Ctrl + C, X and D copy,
 * cut and duplicate the selection of the pointer; Ctrl + V and Ctrl + A from any tool take up the
 * pointer and paste or select every object of the map.
 */
export function listenStageKeys(deps: StageKeysDeps, signal: AbortSignal): void {
  const { selection } = deps;
  window.addEventListener(
    'keydown',
    (event) => {
      if (!deps.open() || event.altKey || isFieldKey(event) || deps.busy()) return;
      const tool = deps.tool();
      if (event.ctrlKey || event.metaKey) {
        const letter = letterOf(event);
        const command = Object.entries(SELECTION_LETTERS).find(([, key]) => key === letter)?.[0];
        if (event.shiftKey || event.repeat || event.defaultPrevented || command === undefined) return;
        // The browser's own Ctrl + D would bookmark the page.
        event.preventDefault();
        if (command === 'paste' || command === 'all') {
          if (tool !== 'pointer') deps.chooseTool('pointer');
          if (command === 'paste') selection.paste();
          else selection.selectAll();
        } else if (tool !== 'pointer') return;
        else if (command === 'copy') selection.copy();
        else if (command === 'cut') {
          if (selection.copy()) selection.remove();
        } else if (selection.copy()) selection.paste();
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
