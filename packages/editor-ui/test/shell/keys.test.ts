// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { showStored, writeStored } from '../../src/controls/stored-text.js';
import {
  CLEAN_VIEW_BINDING,
  type FieldTyping,
  FRAME_LETTER,
  handleShellKey,
  keyboardToHolder,
  SEE_THROUGH_BINDING,
  type ShellKeyActions,
  shellKeyOf,
  watchFieldTyping,
  watchMapKeys,
} from '../../src/shell/keys.js';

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
  it('undoes and redoes with Ctrl or Cmd, and takes V bare, on any layout', () => {
    const page = document.body;
    expect(keyAt(page, { ctrlKey: true, key: 'z', code: 'KeyZ' })).toBe('undo');
    expect(keyAt(page, { metaKey: true, key: 'z', code: 'KeyZ' })).toBe('undo');
    expect(keyAt(page, { ctrlKey: true, shiftKey: true, key: 'Z', code: 'KeyZ' })).toBe('redo');
    expect(keyAt(page, { ctrlKey: true, key: 'y', code: 'KeyY' })).toBe('redo');
    expect(keyAt(page, { key: 'v', code: 'KeyV' })).toBe('flatView');
    expect(keyAt(page, { key: 'м', code: 'KeyV' })).toBe('flatView');
    expect(keyAt(page, { shiftKey: true, key: 'V', code: 'KeyV' })).toBeNull();
    expect(keyAt(page, { ctrlKey: true, key: 'v', code: 'KeyV' })).toBeNull();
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

  it('plays with F5 from anywhere, with any modifier, so the browser never reloads the map', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(document.body, { key: 'F5', code: 'F5' })).toBe('play');
    expect(keyAt(field, { key: 'F5', code: 'F5' })).toBe('play');
    expect(keyAt(document.body, { ctrlKey: true, key: 'F5', code: 'F5' })).toBe('play');
    expect(keyAt(document.body, { shiftKey: true, key: 'F5', code: 'F5', repeat: true })).toBe('play');
  });

  it('leaves every key to an input method composing text', () => {
    const field = document.body.appendChild(document.createElement('input'));
    for (const key of ['F4', 'F1', 'Escape'])
      expect(keyAt(field, { key, code: key, isComposing: true })).toBeNull();
  });

  it('switches a toggle once while its key is held, while undo steps on', () => {
    const page = document.body;
    expect(keyAt(page, { key: 'v', code: 'KeyV', repeat: true })).toBeNull();
    expect(keyAt(page, { key: 'F1', code: 'F1', repeat: true })).toBeNull();
    expect(keyAt(page, { ctrlKey: true, key: 'z', code: 'KeyZ', repeat: true })).toBe('undo');
  });
});

describe('watchMapKeys', () => {
  it('gives the keys to the map after a press on it, and on a button the pointer focused, never in a field, a list walked to or a dialog', () => {
    const lifetime = new AbortController();
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const mapKeys = watchMapKeys(window, canvas, lifetime.signal);
    const [clicked, walkedTo] = [0, 1].map(() => document.body.appendChild(document.createElement('button')));
    const field = document.body.appendChild(document.createElement('input'));
    const row = document.body
      .appendChild(document.createElement('ul'))
      .appendChild(document.createElement('li'));
    row.tabIndex = 0;
    const asking = document.body
      .appendChild(document.createElement('dialog'))
      .appendChild(document.createElement('button'));
    const pressMap = () => canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(mapKeys(document.body)).toBe(true);
    clicked?.focus();
    expect(mapKeys(clicked ?? null)).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    walkedTo?.focus();
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab' }));
    expect(mapKeys(walkedTo ?? null)).toBe(false);
    pressMap();
    expect(mapKeys(walkedTo ?? null)).toBe(true);
    row.focus();
    expect(mapKeys(row)).toBe(false);
    pressMap();
    expect(mapKeys(row)).toBe(true);
    field.focus();
    pressMap();
    expect(mapKeys(field)).toBe(false);
    asking?.focus();
    pressMap();
    expect(mapKeys(asking ?? null)).toBe(false);
    lifetime.abort();
  });
});

describe('handleShellKey', () => {
  /** The shell's actions as a log, with a popover that may be open and a map that may be armed. */
  function shell(popoverOpen: boolean, mapArmed = false, continuous = false, held = false, searches = true) {
    const done: string[] = [];
    let open = popoverOpen;
    let armed = mapArmed;
    let clean = false;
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
      leaveField: (field) => done.push(`leave ${field.tagName.toLowerCase()}`),
      escape: () => done.push('ladder'),
      help: () => done.push('help'),
      save: () => done.push('save'),
      play: () => done.push('play'),
      travel: (direction) => done.push(direction),
      walk: (direction) => done.push(direction === 1 ? 'next' : 'previous'),
      flatView: () => done.push('flat'),
      grid: () => done.push('grid'),
      seeThrough: () => done.push('seeThrough'),
      frame: () => done.push('frame'),
      search: () => {
        done.push('search');
        return searches;
      },
      stage: (index) => done.push(`stage ${index}`),
      held: () => held,
      cleanBinding: CLEAN_VIEW_BINDING,
      seeThroughBinding: SEE_THROUGH_BINDING,
      mapKeys: () => true,
      clean: () => clean,
      toggleClean() {
        clean = !clean;
        done.push(clean ? 'clean' : 'editor');
      },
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
      { key: 'v', code: 'KeyV' },
    ];
    expect(keys.map((key) => press(key))).toEqual([true, true, true, true]);
    expect(done).toEqual([]);
  });

  it('shows the clean view with its key, leaves it with the key or Esc, and lets no other key of the shell act meanwhile', () => {
    const { done, press } = shell(false, true);
    const clean = { key: CLEAN_VIEW_BINDING, code: CLEAN_VIEW_BINDING };
    expect(press(clean)).toBe(true);
    const others = [
      { key: 'F1', code: 'F1' },
      { key: 'F4', code: 'F4' },
      { key: 'F5', code: 'F5' },
      { key: '2', code: 'Digit2' },
      { ctrlKey: true, key: 'z', code: 'KeyZ' },
      { key: FRAME_LETTER, code: 'KeyF' },
    ];
    expect(others.map((key) => press(key))).toEqual(others.map(() => true));
    // Esc leaves the clean view before it cancels the armed map, which waits as it was.
    expect(press({ key: 'Escape', code: 'Escape' })).toBe(true);
    press(clean);
    press({ ctrlKey: true, key: 's', code: 'KeyS' });
    press(clean);
    expect(done).toEqual(['clean', 'editor', 'clean', 'save', 'editor']);
  });

  it("saves once per press under an open popover too, and keeps the key from the browser's own save", () => {
    const { done, press } = shell(true);
    const save = { ctrlKey: true, key: 's', code: 'KeyS' };
    expect([press(save), press({ ...save, repeat: true })]).toEqual([true, true]);
    expect(done).toEqual(['save']);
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

  it('leaves a focused field with the Esc it left to the shell before the armed map, but not a field of a dialog or a popover', () => {
    const { done, actions } = shell(false, true);
    const escFrom = (target: HTMLElement): boolean => {
      const event = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Escape',
        code: 'Escape',
      });
      target.focus();
      target.addEventListener('keydown', (pressed) => handleShellKey(pressed, actions, TYPING), {
        once: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const panel = document.body.appendChild(document.createElement('div'));
    const number = panel.appendChild(document.createElement('input'));
    number.type = 'number';
    expect(escFrom(number)).toBe(true);
    expect(escFrom(panel.appendChild(document.createElement('textarea')))).toBe(true);
    // A field that handed the keyboard on itself took its layer with it.
    const name = panel.appendChild(document.createElement('input'));
    const home = panel.appendChild(document.createElement('button'));
    name.addEventListener('keydown', () => home.focus());
    expect(escFrom(name)).toBe(true);
    escFrom(home);
    expect(done).toEqual(['leave input', 'leave textarea', 'disarm']);
    const dialog = document.body.appendChild(document.createElement('dialog'));
    const popover = document.body.appendChild(document.createElement('div'));
    popover.setAttribute('popover', '');
    escFrom(dialog.appendChild(document.createElement('input')));
    escFrom(popover.appendChild(document.createElement('input')));
    expect(done).toEqual(['leave input', 'leave textarea', 'disarm', 'ladder', 'ladder']);
  });

  it('hands the keyboard from a field to the nearest part round it that holds it, never to the page', () => {
    const panel = document.body.appendChild(document.createElement('div'));
    panel.tabIndex = -1;
    const form = panel.appendChild(document.createElement('div'));
    const field = form.appendChild(document.createElement('input'));
    field.focus();
    expect(keyboardToHolder(field)).toBe(true);
    expect(document.activeElement).toBe(panel);
    const loose = document.body.appendChild(document.createElement('input'));
    loose.focus();
    expect(keyboardToHolder(loose)).toBe(false);
    expect(document.activeElement).toBe(loose);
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
});
