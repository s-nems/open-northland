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

  it('scrolls a control it covers up clear of it, and leaves one it does not cover', () => {
    const toasts = createToasts(document.body);
    const list = document.createElement('div');
    list.style.overflowY = 'auto';
    Object.defineProperties(list, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
    const field = document.createElement('button');
    list.append(field);
    document.body.append(list);
    /** jsdom lays nothing out: the boxes are set by hand, in px from the top of the window. */
    const place = (node: Element, top: number, height: number): void => {
      node.getBoundingClientRect = () => new DOMRect(400, top, 200, height);
    };
    toasts.show('1 z 4: puste pole');
    const toast = document.querySelector('.editor-toast');
    if (toast === null) throw new Error('no toast');
    place(toast, 660, 56);
    place(field, 600, 26);
    toasts.keepClear(field);
    expect(list.scrollTop).toBe(0);
    place(field, 670, 26);
    toasts.keepClear(field);
    // The field's bottom at 696 moves 8 px above the toast's top at 660.
    expect(list.scrollTop).toBe(44);
    toasts.dispose();
  });
});
