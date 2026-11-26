// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { showStored, typedOver, writeStored } from '../../../../src/entries/editor/shell/stored-text.js';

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
});
