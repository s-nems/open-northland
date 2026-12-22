// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createNumberField, createOptionalNumberField } from '../../src/controls/number-field.js';

const RANGE = { least: 1, most: 100 } as const;
const HELD = 40;
const TYPED = '75';

/** Esc on `input`: whether the field answered it itself. */
function pressEsc(input: HTMLInputElement): boolean {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' });
  input.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('Esc in a number field', () => {
  it('puts back the number it held over typing, then leaves the key to the shell', () => {
    const committed: number[] = [];
    const field = createNumberField('', '', RANGE, '', (value) => committed.push(value));
    field.show(HELD);
    field.input.value = TYPED;
    expect(pressEsc(field.input)).toBe(true);
    expect(field.input.value).toBe(String(HELD));
    expect(pressEsc(field.input)).toBe(false);
    expect(committed).toEqual([]);
  });
});

describe('an emptied number field', () => {
  const empty = (input: HTMLInputElement): void => {
    input.value = '';
    input.dispatchEvent(new Event('change'));
  };

  it('is refused and shows its number again, and commits none where it may stand empty', () => {
    const committed: (number | null)[] = [];
    const field = createNumberField('', '', RANGE, 'od 1 do 100', (value) => committed.push(value));
    field.show(HELD);
    empty(field.input);
    expect([field.input.value, field.note.textContent, committed]).toEqual([String(HELD), 'od 1 do 100', []]);
    const optional = createOptionalNumberField('', '', RANGE, '', (value) => committed.push(value));
    optional.show(HELD, '');
    empty(optional.input);
    expect([optional.input.value, committed]).toEqual(['', [null]]);
  });
});
