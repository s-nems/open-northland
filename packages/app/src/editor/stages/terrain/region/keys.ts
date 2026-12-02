import type { RegionTurn } from '@open-northland/editor/terrain';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import { CLIPBOARD_LETTERS, ctrlName, ESC_NAME, letterName, letterOf } from '../../../shell/keys.js';

/** The letters of the tool's actions, with Ctrl or Cmd for the clipboard's. */
const LETTERS = {
  all: CLIPBOARD_LETTERS.all,
  copy: CLIPBOARD_LETTERS.copy,
  cut: CLIPBOARD_LETTERS.cut,
  paste: CLIPBOARD_LETTERS.paste,
  move: 'd',
  mirrorX: 'x',
  mirrorY: 'y',
  halfTurn: 'o',
} as const;
export const KEY_NAMES = {
  all: ctrlName(LETTERS.all),
  copy: ctrlName(LETTERS.copy),
  cut: ctrlName(LETTERS.cut),
  paste: ctrlName(LETTERS.paste),
  move: letterName(LETTERS.move),
  deselect: ESC_NAME,
  mirrorX: letterName(LETTERS.mirrorX),
  mirrorY: letterName(LETTERS.mirrorY),
  halfTurn: letterName(LETTERS.halfTurn),
  quarterTurn: `Shift + ${letterName(LETTERS.halfTurn)}`,
} as const;

/** The actions of „Zaznacz” its keys run. */
export interface RegionKeysDeps {
  /** Whether the tool is shown, chosen and free. */
  readonly active: () => boolean;
  readonly selectAll: () => void;
  readonly copy: () => void;
  readonly cut: () => void;
  readonly paste: () => void;
  readonly startMove: () => void;
  readonly turn: (how: RegionTurn) => void;
}

/** Ctrl + A, C, X and V, D for „Przenieś”, and X, Y, O and Shift + O to lay the clipboard out. */
export function listenRegionKeys(deps: RegionKeysDeps, signal: AbortSignal): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!deps.active() || event.isComposing || event.altKey || event.repeat || isFieldKey(event)) return;
      const letter = letterOf(event);
      const command = event.ctrlKey || event.metaKey;
      const act = (run: () => void): void => {
        event.preventDefault();
        run();
      };
      if (command) {
        if (event.shiftKey) return;
        if (letter === LETTERS.all) act(deps.selectAll);
        else if (letter === LETTERS.copy) act(deps.copy);
        else if (letter === LETTERS.cut) act(deps.cut);
        else if (letter === LETTERS.paste) act(deps.paste);
        return;
      }
      if (letter === LETTERS.halfTurn && event.shiftKey) {
        act(() => deps.turn('quarterTurn'));
        return;
      }
      if (event.shiftKey) return;
      if (letter === LETTERS.move) act(deps.startMove);
      else if (letter === LETTERS.mirrorX) act(() => deps.turn('mirrorX'));
      else if (letter === LETTERS.mirrorY) act(() => deps.turn('mirrorY'));
      else if (letter === LETTERS.halfTurn) act(() => deps.turn('halfTurn'));
    },
    { signal },
  );
}
