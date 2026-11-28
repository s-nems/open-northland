// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  type FieldTyping,
  gridWalk,
  handleShellKey,
  lineWalk,
  rowWalk,
  type ShellKeyActions,
  shellKeyOf,
  watchFieldTyping,
} from '../../../../src/entries/editor/shell/keys.js';
import { showStored, writeStored } from '../../../../src/entries/editor/shell/stored-text.js';

/** Every field holds typing it has not committed. */
const TYPING: FieldTyping = () => true;

// A dialog a test appends stays out of the files that run after it.
afterEach(() => document.body.replaceChildren());

/** The answer for a keydown dispatched at `target`, so the event carries it as a browser's does. */
function keyAt(
  target: EventTarget,
  init: KeyboardEventInit,
  typing: FieldTyping = TYPING,
): ReturnType<typeof shellKeyOf> | undefined {
  let answer: ReturnType<typeof shellKeyOf> | undefined;
  target.addEventListener('keydown', (event) => (answer = shellKeyOf(event as KeyboardEvent, typing)), {
    once: true,
  });
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
  return answer;
}

describe('shellKeyOf', () => {
  it('undoes and redoes with Ctrl or Cmd, and takes V and M bare, on any layout', () => {
    const page = document.body;
    expect(keyAt(page, { ctrlKey: true, key: 'z', code: 'KeyZ' })).toBe('undo');
    expect(keyAt(page, { metaKey: true, key: 'z', code: 'KeyZ' })).toBe('undo');
    expect(keyAt(page, { ctrlKey: true, shiftKey: true, key: 'Z', code: 'KeyZ' })).toBe('redo');
    expect(keyAt(page, { ctrlKey: true, key: 'y', code: 'KeyY' })).toBe('redo');
    expect(keyAt(page, { key: 'v', code: 'KeyV' })).toBe('flatView');
    expect(keyAt(page, { key: 'м', code: 'KeyV' })).toBe('flatView');
    expect(keyAt(page, { key: 'm', code: 'KeyM' })).toBe('mapPane');
    expect(keyAt(page, { key: 'ь', code: 'KeyM' })).toBe('mapPane');
    expect(keyAt(page, { shiftKey: true, key: 'M', code: 'KeyM' })).toBeNull();
    expect(keyAt(page, { ctrlKey: true, key: 'm', code: 'KeyM' })).toBeNull();
    expect(keyAt(page, { key: 'b', code: 'KeyB' })).toBeNull();
  });

  it('saves with Ctrl or Cmd and S from anywhere, a text field included', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(document.body, { ctrlKey: true, key: 's', code: 'KeyS' })).toBe('save');
    expect(keyAt(field, { metaKey: true, key: 's', code: 'KeyS' })).toBe('save');
    expect(keyAt(field, { ctrlKey: true, key: 'ы', code: 'KeyS' })).toBe('save');
    expect(keyAt(document.body, { ctrlKey: true, shiftKey: true, key: 'S', code: 'KeyS' })).toBeNull();
    expect(keyAt(document.body, { key: 's', code: 'KeyS' })).toBeNull();
  });

  it('leaves undo and the letters to a text field, while F1 and Esc reach the shell from it', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(field, { ctrlKey: true, key: 'z', code: 'KeyZ' })).toBeNull();
    expect(keyAt(field, { key: 'm', code: 'KeyM' })).toBeNull();
    expect(keyAt(field, { key: 'v', code: 'KeyV' })).toBeNull();
    expect(keyAt(field, { key: 'F1', code: 'F1' })).toBe('help');
    expect(keyAt(field, { key: 'Escape', code: 'Escape' })).toBe('escape');
  });

  it('leaves undo and redo to a field only while it holds typing it has not committed', () => {
    const field = document.body.appendChild(document.createElement('textarea'));
    const signal = new AbortController().signal;
    const typing = watchFieldTyping(window, signal);
    const undo = { ctrlKey: true, key: 'z', code: 'KeyZ' };
    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(keyAt(field, undo, typing)).toBe('undo');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(keyAt(field, undo, typing)).toBeNull();
    expect(keyAt(field, { ctrlKey: true, key: 'y', code: 'KeyY' }, typing)).toBeNull();
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(keyAt(field, undo, typing)).toBe('undo');
    expect(keyAt(field, { key: 'm', code: 'KeyM' }, typing)).toBeNull();
  });

  it('steps the history from a field of a stored text once Esc put the text back, typed or not', () => {
    const field = document.body.appendChild(document.createElement('textarea'));
    const typing = watchFieldTyping(window, new AbortController().signal);
    const undo = { ctrlKey: true, key: 'z', code: 'KeyZ' };
    showStored(field, 'Fiord');
    field.focus();
    field.value = 'Fiord X';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(keyAt(field, undo, typing)).toBeNull();
    writeStored(field, 'Fiord');
    expect(keyAt(field, undo, typing)).toBe('undo');
  });

  it('walks the problems with F8 and Shift + F8 from anywhere, once a press', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(document.body, { key: 'F8', code: 'F8' })).toBe('nextProblem');
    expect(keyAt(field, { shiftKey: true, key: 'F8', code: 'F8' })).toBe('previousProblem');
    expect(keyAt(document.body, { key: 'F8', code: 'F8', repeat: true })).toBeNull();
    expect(keyAt(document.body, { ctrlKey: true, key: 'F8', code: 'F8' })).toBeNull();
    expect(keyAt(document.body, { altKey: true, key: 'F8', code: 'F8' })).toBeNull();
  });

  it('plays with F5 from anywhere, with any modifier, so the browser never reloads the map', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(document.body, { key: 'F5', code: 'F5' })).toBe('play');
    expect(keyAt(field, { key: 'F5', code: 'F5' })).toBe('play');
    expect(keyAt(document.body, { ctrlKey: true, key: 'F5', code: 'F5' })).toBe('play');
    expect(keyAt(document.body, { shiftKey: true, key: 'F5', code: 'F5', repeat: true })).toBe('play');
  });

  it('leaves every key to an input method composing text', () => {
    const field = document.body.appendChild(document.createElement('input'));
    for (const key of ['F8', 'F1', 'Escape'])
      expect(keyAt(field, { key, code: key, isComposing: true })).toBeNull();
  });

  it('switches a toggle once while its key is held, while undo steps on', () => {
    const page = document.body;
    expect(keyAt(page, { key: 'v', code: 'KeyV', repeat: true })).toBeNull();
    expect(keyAt(page, { key: 'm', code: 'KeyM', repeat: true })).toBeNull();
    expect(keyAt(page, { key: 'F1', code: 'F1', repeat: true })).toBeNull();
    expect(keyAt(page, { ctrlKey: true, key: 'z', code: 'KeyZ', repeat: true })).toBe('undo');
  });
});

describe('handleShellKey', () => {
  /** The shell's actions as a log, with a popover that may be open and a map that may be armed. */
  function shell(popoverOpen: boolean, mapArmed = false, continuous = false, held = false) {
    const done: string[] = [];
    let open = popoverOpen;
    let armed = mapArmed;
    const actions: ShellKeyActions = {
      openPopover: () => {
        if (!open) return undefined;
        return {
          close: () => {
            open = false;
            done.push('close');
          },
        };
      },
      armed: () =>
        armed
          ? {
              close: () => {
                armed = false;
                done.push('disarm');
              },
              continuous,
            }
          : null,
      escape: () => done.push('ladder'),
      help: () => done.push('help'),
      save: () => done.push('save'),
      play: () => done.push('play'),
      travel: (direction) => done.push(direction),
      walk: (direction) => done.push(direction === 1 ? 'next' : 'previous'),
      flatView: () => done.push('flat'),
      mapPane: () => done.push('pane'),
      held: () => held,
    };
    const press = (init: KeyboardEventInit, answered = false): boolean => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      if (answered) event.preventDefault();
      handleShellKey(event, actions, TYPING);
      return event.defaultPrevented;
    };
    return { done, press, actions };
  }

  it('answers no key while the editor is held, and keeps each from the page', () => {
    const { done, press } = shell(false, false, false, true);
    const keys = [
      { ctrlKey: true, key: 'z', code: 'KeyZ' },
      { ctrlKey: true, key: 's', code: 'KeyS' },
      { key: 'F1', code: 'F1' },
      { key: 'm', code: 'KeyM' },
    ];
    expect(keys.map((key) => press(key))).toEqual([true, true, true, true]);
    expect(done).toEqual([]);
  });

  it('walks the problems with F8 and Shift + F8 and takes them from the page', () => {
    const { done, press } = shell(false);
    expect([press({ key: 'F8', code: 'F8' }), press({ shiftKey: true, key: 'F8', code: 'F8' })]).toEqual([
      true,
      true,
    ]);
    expect(done).toEqual(['next', 'previous']);
  });

  it("saves once per press under an open popover too, and keeps the key from the browser's own save", () => {
    const { done, press } = shell(true);
    const save = { ctrlKey: true, key: 's', code: 'KeyS' };
    expect([press(save), press({ ...save, repeat: true })]).toEqual([true, true]);
    expect(done).toEqual(['save']);
  });

  it('leaves the walk to an open popover, which Esc closes, while help still answers', () => {
    const { done, press } = shell(true);
    press({ key: 'F8', code: 'F8' });
    press({ key: 'F1', code: 'F1' });
    press({ key: 'Escape', code: 'Escape' });
    press({ key: 'F8', code: 'F8' });
    expect(done).toEqual(['help', 'close', 'next']);
  });

  it('cancels an armed map with Esc after the popover, and undoes through it in one press', () => {
    const { done, press } = shell(true, true);
    press({ key: 'Escape', code: 'Escape' });
    press({ ctrlKey: true, key: 'z', code: 'KeyZ' });
    expect(done).toEqual(['close', 'disarm', 'undo']);
    const armed = shell(false, true);
    armed.press({ key: 'Escape', code: 'Escape' });
    expect(armed.done).toEqual(['disarm']);
  });

  it('undoes one thing a press with Esc, innermost first: the popover, the armed map, then the ladder', () => {
    const { done, press } = shell(true, true);
    for (let at = 0; at < 4; at++) press({ key: 'Escape', code: 'Escape' });
    expect(done).toEqual(['close', 'disarm', 'ladder', 'ladder']);
  });

  it('leaves an Esc a control answered itself, as a search field emptying its text, to it', () => {
    const { done, press } = shell(false, true);
    press({ key: 'Escape', code: 'Escape' }, true);
    expect(done).toEqual([]);
    press({ key: 'Escape', code: 'Escape' });
    press({ key: 'Escape', code: 'Escape' }, true);
    expect(done).toEqual(['disarm']);
  });

  it('plays once per press, never under a popover or from a dialog, and keeps F5 from the browser', () => {
    const { done, press, actions } = shell(false);
    const f5 = { key: 'F5', code: 'F5' };
    expect([press(f5), press({ ...f5, repeat: true })]).toEqual([true, true]);
    const dialog = document.body.appendChild(document.createElement('dialog'));
    const inside = dialog.appendChild(document.createElement('button'));
    const fromDialog = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...f5 });
    inside.addEventListener('keydown', (event) => handleShellKey(event, actions, TYPING), { once: true });
    inside.dispatchEvent(fromDialog);
    expect(fromDialog.defaultPrevented).toBe(true);
    expect(done).toEqual(['play']);
    const covered = shell(true);
    expect(covered.press(f5)).toBe(true);
    expect(covered.done).toEqual([]);
  });

  it('undoes and redoes through a continuous pick, which goes on', () => {
    const { done, press } = shell(false, true, true);
    press({ ctrlKey: true, key: 'z', code: 'KeyZ' });
    press({ ctrlKey: true, key: 'y', code: 'KeyY' });
    press({ key: 'Escape', code: 'Escape' });
    expect(done).toEqual(['undo', 'redo', 'disarm']);
  });
});

describe('rowWalk', () => {
  it('steps round the ends of a tab row with the arrows and goes to its ends with Home and End', () => {
    expect(rowWalk('ArrowRight', 4, 5)).toBe(0);
    expect(rowWalk('ArrowLeft', 0, 5)).toBe(4);
    expect(rowWalk('End', 1, 5)).toBe(4);
    expect(rowWalk('Home', 3, 5)).toBe(0);
    expect(rowWalk('ArrowDown', 3, 5)).toBeNull();
  });
});

describe('lineWalk', () => {
  it('steps a line up or down without passing an end, and goes to the ends with Home and End', () => {
    expect(lineWalk('ArrowDown', -1, 3)).toBe(0);
    expect(lineWalk('ArrowDown', 2, 3)).toBe(2);
    expect(lineWalk('ArrowUp', 0, 3)).toBe(0);
    expect(lineWalk('End', 0, 3)).toBe(2);
    expect(lineWalk('Home', 2, 3)).toBe(0);
    expect(lineWalk('ArrowLeft', 1, 3)).toBeNull();
    expect(lineWalk('ArrowDown', 0, 0)).toBeNull();
  });
});

describe('gridWalk', () => {
  const columns = [3, 1, 2];
  const press = (key: string, ctrlKey = false) => ({ key, ctrlKey, metaKey: false });
  it('steps along a line and from line to line without passing an end', () => {
    expect(gridWalk(press('ArrowRight'), { line: 0, column: 1 }, columns)).toEqual({ line: 0, column: 2 });
    expect(gridWalk(press('ArrowRight'), { line: 0, column: 2 }, columns)).toBeNull();
    expect(gridWalk(press('ArrowLeft'), { line: 2, column: 0 }, columns)).toBeNull();
    expect(gridWalk(press('ArrowUp'), { line: 0, column: 0 }, columns)).toBeNull();
    expect(gridWalk(press('ArrowDown'), { line: 2, column: 1 }, columns)).toBeNull();
  });

  it('keeps the place in the line as far as the next line reaches', () => {
    expect(gridWalk(press('ArrowDown'), { line: 0, column: 2 }, columns)).toEqual({ line: 1, column: 0 });
    expect(gridWalk(press('ArrowUp'), { line: 2, column: 1 }, columns)).toEqual({ line: 1, column: 0 });
  });

  it("goes to a line's ends with Home and End, and to the first and the last line with Ctrl", () => {
    expect(gridWalk(press('End'), { line: 0, column: 0 }, columns)).toEqual({ line: 0, column: 2 });
    expect(gridWalk(press('Home'), { line: 2, column: 1 }, columns)).toEqual({ line: 2, column: 0 });
    expect(gridWalk(press('End', true), { line: 0, column: 2 }, columns)).toEqual({ line: 2, column: 0 });
    expect(gridWalk(press('Home', true), { line: 2, column: 1 }, columns)).toEqual({ line: 0, column: 0 });
    expect(gridWalk(press('Enter'), { line: 0, column: 0 }, columns)).toBeNull();
  });
});
