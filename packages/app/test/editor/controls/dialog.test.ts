// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type DialogActions,
  openEditorDialog,
  openEditorDialogs,
} from '../../../src/editor/controls/dialog.js';
import { setDisabled, setTip } from '../../../src/hud/dom/parts/dom.js';
import { TIP_DELAY_MS } from '../../../src/hud/dom/parts/tip-layer.js';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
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
const footLabels = (window: HTMLElement): (string | null)[] =>
  [...window.querySelectorAll('.editor-dialog__foot button')].map((node) => node.textContent);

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

  it('counts among the open dialogs from its opening to its end', () => {
    const before = openEditorDialogs();
    const first = asking().dialog;
    const second = asking().dialog;
    expect(openEditorDialogs()).toBe(before + 2);
    first.element.dispatchEvent(new Event('close'));
    first.close();
    expect(openEditorDialogs()).toBe(before + 1);
    second.close();
    expect(openEditorDialogs()).toBe(before);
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
  it('lays out its foot under what the owner fills, and presses the primary button once with Enter', () => {
    const { dialog, ran, closed, field } = asking();
    expect(footLabels(dialog.window)).toEqual(['Anuluj', 'Zostaw linie', 'Usuń']);
    expect(dialog.body.nextElementSibling?.className).toBe('editor-dialog__foot');
    expect(dialog.primary.classList.contains('editor-danger')).toBe(false);
    expect(document.activeElement).toBe(dialog.window);
    enter(field);
    expect(ran).toEqual(['remove']);
    expect(closed).toHaveBeenCalledOnce();
  });

  it('leaves Enter on a button to the button, and lets its owner refuse the primary one', () => {
    const { dialog, ran, closed, field } = asking();
    enter(dialog.window.querySelector('.editor-dialog__foot button') as Element);
    dialog.primary.disabled = true;
    enter(field);
    expect(ran).toEqual([]);
    expect(closed).not.toHaveBeenCalled();
  });

  it('stays open on a press of the primary button its owner holds, and on Enter', () => {
    const { dialog, ran, closed, field } = asking();
    setDisabled(dialog.primary, true);
    dialog.primary.click();
    enter(field);
    expect(ran).toEqual([]);
    expect(closed).not.toHaveBeenCalled();
    setDisabled(dialog.primary, false);
    dialog.primary.click();
    expect(ran).toEqual(['remove']);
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

  it('shows the tip of a control inside it, over the editor, and takes its chip along when it closes', () => {
    vi.useFakeTimers();
    try {
      const { dialog } = asking();
      const waiting = dialog.body.appendChild(document.createElement('button'));
      setTip(waiting, 'Zapis mapy do pliku jeszcze powstaje.');
      waiting.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 10, clientY: 10 }));
      vi.advanceTimersByTime(TIP_DELAY_MS);
      const chip = [...dialog.element.querySelectorAll<HTMLElement>('div')].find(
        (node) => node.textContent === 'Zapis mapy do pliku jeszcze powstaje.',
      );
      expect(chip?.style.display).toBe('block');
      dialog.close();
      expect(document.body.textContent).not.toContain('Zapis mapy do pliku jeszcze powstaje.');
    } finally {
      vi.useRealTimers();
    }
  });
});
