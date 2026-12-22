// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { type DialogActions, openEditorDialog } from '../../src/controls/dialog.js';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A dialog that asks, with one choice beside its primary button, and what its buttons ran. */
function asking(startOn?: DialogActions['startOn'], danger?: DialogActions['danger']) {
  const ran: string[] = [];
  const closed = vi.fn();
  const dialog = openEditorDialog({
    title: 'Usunąć regułę?',
    width: 400,
    scale: 1,
    closeLabel: 'Zamknij',
    closed,
    actions: {
      cancel: 'Anuluj',
      choices: [{ label: 'Zostaw linie', run: () => ran.push('keep') }],
      primary: { label: 'Usuń', run: () => ran.push('remove') },
      ...(startOn === undefined ? {} : { startOn }),
      ...(danger === undefined ? {} : { danger }),
    },
  });
  const field = dialog.body.appendChild(document.createElement('input'));
  return { dialog, ran, closed, field };
}

const enter = (target: Element): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
};

describe('a dialog closing', () => {
  it('tells its owner at once, before the browser says it closed, and only once', async () => {
    // A browser fires a dialog's close event a task after it closed.
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      setTimeout(() => this.dispatchEvent(new Event('close')));
    };
    const { dialog, ran, closed } = asking();
    const press = [...dialog.window.querySelectorAll('button')].find((node) => node.textContent === 'Usuń');
    press?.click();
    expect([closed.mock.calls.length, ran]).toEqual([1, ['remove']]);
    expect(document.querySelector('dialog')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve));
    expect(closed).toHaveBeenCalledOnce();
  });

  it('ends on a close of its own, as Esc makes it, once', () => {
    const { dialog, closed } = asking();
    dialog.element.dispatchEvent(new Event('close'));
    dialog.close();
    expect(closed).toHaveBeenCalledOnce();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('closes unanswered once the map it tells about changes, and hears no change after', () => {
    const listeners = new Set<() => void>();
    const closed = vi.fn();
    const run = vi.fn();
    openEditorDialog({
      title: 'Usunąć regułę?',
      width: 400,
      scale: 1,
      about: {
        listen(listener) {
          const heard = () => listener({ kind: 'document' } as Parameters<typeof listener>[0]);
          listeners.add(heard);
          return () => listeners.delete(heard);
        },
      },
      closed,
      actions: { cancel: 'Anuluj', primary: { label: 'Usuń', run } },
    });
    for (const heard of listeners) heard();
    expect([closed.mock.calls.length, run.mock.calls.length, listeners.size]).toEqual([1, 0, 0]);
    expect(document.querySelector('dialog')).toBeNull();
  });
});

describe('a click beside the window', () => {
  const press = (target: Element): void => {
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
  };
  const click = (target: Element): void => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  };

  it('closes the dialog as Esc does, and runs none of its buttons', () => {
    const { dialog, ran, closed } = asking();
    press(dialog.element);
    click(dialog.element);
    expect(closed).toHaveBeenCalledOnce();
    expect(ran).toEqual([]);
    expect(dialog.element.isConnected).toBe(false);
  });

  it('leaves the dialog open for a click inside, and for a drag from inside that ends beside it', () => {
    const { dialog, closed } = asking();
    press(dialog.window);
    click(dialog.window);
    press(dialog.window);
    click(dialog.element);
    expect(closed).not.toHaveBeenCalled();
  });
});

describe('a dialog that asks', () => {
  it('leaves Enter on a button to the button, and lets its owner refuse the primary one', () => {
    const { dialog, ran, closed, field } = asking();
    enter(dialog.window.querySelector('.editor-dialog__foot button') as Element);
    dialog.primary.disabled = true;
    enter(field);
    expect(ran).toEqual([]);
    expect(closed).not.toHaveBeenCalled();
  });

  it('opens on the cancel button for a choice that takes something away, and Enter cancels', () => {
    const { dialog, ran, closed } = asking('cancel', true);
    expect(document.activeElement?.textContent).toBe('Anuluj');
    // A primary button that deletes wears red; the plain one does not.
    expect(dialog.primary.classList.contains('editor-danger')).toBe(true);
    enter(dialog.window);
    expect(ran).toEqual([]);
    expect(closed).toHaveBeenCalledOnce();
  });
});
