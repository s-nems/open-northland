// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { createToasts } from '../../src/controls/toast.js';

afterEach(() => document.body.replaceChildren());

const STEP = {};

describe('the toasts', () => {
  it('carry their actions in order, and an action taken takes the toast down', () => {
    const toasts = createToasts(document.body, () => STEP);
    const ran: string[] = [];
    toasts.show('Usunięto gracza.', [
      { label: 'Cofnij', run: () => ran.push('undo') },
      { label: 'Pokaż reguły do uzupełnienia (3)', run: () => ran.push('rules') },
    ]);
    const actions = [...document.querySelectorAll<HTMLButtonElement>('.editor-toast__action')];
    expect(actions.map((action) => action.textContent)).toEqual([
      'Cofnij',
      'Pokaż reguły do uzupełnienia (3)',
    ]);
    actions[1]?.click();
    expect(ran).toEqual(['rules']);
    expect(document.querySelector('.editor-toast')).toBeNull();
    toasts.dispose();
  });

  it('take an undo away once another step follows the one the toast tells of', () => {
    let step = STEP;
    const undone: object[] = [];
    const toasts = createToasts(document.body, () => step);
    const labels = () =>
      [...document.querySelectorAll('.editor-toast__action')].map((action) => action.textContent);
    const show = () =>
      toasts.show('Usunięto gracza.', [
        { label: 'Cofnij', run: () => undone.push(step), undoesStep: true },
        { label: 'Pokaż', run: () => {} },
      ]);
    show();
    toasts.stepped();
    expect(labels()).toEqual(['Cofnij', 'Pokaż']);
    const later = {};
    step = later;
    toasts.stepped();
    expect(labels()).toEqual(['Pokaż']);

    // A press that comes before the history was looked at again undoes nothing either.
    show();
    step = {};
    document.querySelector<HTMLButtonElement>('.editor-toast__action')?.click();
    expect(undone).toEqual([]);
    expect(labels()).toEqual(['Pokaż']);
    toasts.dispose();
  });
});
