// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createNumberField, createOptionalNumberField } from '../../../src/editor/controls/number-field.js';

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

  it('puts back the empty field of a default the same way', () => {
    const field = createOptionalNumberField('', '', RANGE, '', () => undefined);
    field.show(null, '');
    field.input.value = TYPED;
    expect(pressEsc(field.input)).toBe(true);
    expect(field.input.value).toBe('');
    expect(pressEsc(field.input)).toBe(false);
  });
});
