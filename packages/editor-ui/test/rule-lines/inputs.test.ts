// @vitest-environment jsdom

import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { typedValue } from '../../src/rule-lines/inputs.js';

afterEach(() => document.body.replaceChildren());

describe('a typed number', () => {
  it('says under the field what it takes: its bounds, a least value, or any whole number', async () => {
    const words = (await loadEditorMessages('pol')).rules.slots.typed;
    const hint = (min: number, max: number): string | null =>
      typedValue({
        label: 'Ile',
        value: null,
        min,
        max,
        clock: false,
        words,
        done: () => undefined,
      }).element.querySelector('.editor-note')?.textContent ?? null;
    expect([hint(1, 100), hint(0, INT32_MAX), hint(INT32_MIN, INT32_MAX)]).toEqual([
      'Od 1 do 100.',
      'Od 0 wzwyż.',
      'Liczba całkowita, także ujemna.',
    ]);
  });
});
