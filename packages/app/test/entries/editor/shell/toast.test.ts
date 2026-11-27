// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { createToasts } from '../../../../src/entries/editor/shell/toast.js';

afterEach(() => document.body.replaceChildren());

describe('the toasts', () => {
  it('carry their actions in order, and an action taken takes the toast down', () => {
    const toasts = createToasts(document.body);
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
});
