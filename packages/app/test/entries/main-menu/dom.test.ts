// @vitest-environment jsdom

import { expect, it } from 'vitest';
import { holdsText, node } from '../../../src/entries/main-menu/dom.js';

it('keeps Esc in a text field that holds text, and in no other control', () => {
  const input = (type: string, value: string): HTMLInputElement => {
    const field = node('input');
    field.type = type;
    field.value = value;
    return field;
  };
  for (const type of ['text', 'search', 'password']) {
    expect(holdsText(input(type, 'hej'))).toBe(true);
    expect(holdsText(input(type, ''))).toBe(false);
  }
  expect(holdsText(input('range', '50'))).toBe(false);
  expect(holdsText(node('button', '', 'hej'))).toBe(false);
  expect(holdsText(null)).toBe(false);
});
