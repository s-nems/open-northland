// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { showStored, takeBackOnEscape, typedOver, writeStored } from '../../src/controls/stored-text.js';

afterEach(() => {
  document.body.replaceChildren();
});

describe('a field of a stored text', () => {
  it('shows a new stored text in the field the keyboard is in until the author types, then keeps the typing', () => {
    const field = document.createElement('input');
    document.body.append(field);
    showStored(field, 'Fiord');
    field.focus();
    showStored(field, 'Fiord Zachodni');
    expect([field.value, typedOver(field)]).toEqual(['Fiord Zachodni', false]);
    field.value = 'Fiord Wsch';
    showStored(field, 'Fiord');
    expect([field.value, typedOver(field)]).toEqual(['Fiord Wsch', true]);
    // Without the keyboard the field shows the map again; a commit writes what the map stored.
    field.blur();
    showStored(field, 'Fiord');
    expect(field.value).toBe('Fiord');
    field.focus();
    field.value = ' Fiord Wschodni ';
    writeStored(field, 'Fiord Wschodni');
    expect([field.value, typedOver(field)]).toEqual(['Fiord Wschodni', false]);
  });

  it('puts the stored text back on Esc, and leaves the key alone with nothing typed or in an input method', () => {
    const field = document.createElement('input');
    document.body.append(field);
    writeStored(field, 'Fiord');
    takeBackOnEscape(field, () => 'Fiord');
    const reached = vi.fn();
    document.body.addEventListener('keydown', reached);
    /** Esc in the field; whether it went on to the page unanswered. */
    const pressEscape = (isComposing = false): boolean => {
      reached.mockClear();
      const key = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        isComposing,
      });
      return field.dispatchEvent(key) && reached.mock.calls.length === 1;
    };
    expect(pressEscape()).toBe(true);
    field.value = 'Fiord W';
    expect([pressEscape(true), field.value]).toEqual([true, 'Fiord W']);
    expect([pressEscape(), field.value]).toEqual([false, 'Fiord']);
    document.body.removeEventListener('keydown', reached);
  });
});
