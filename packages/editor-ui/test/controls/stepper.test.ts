// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createStepper } from '../../src/controls/stepper.js';
import { editorMessages } from '../../src/i18n/pol/index.js';

const MOST = 40;

describe('a count typed into a stepper', () => {
  it('shows the bound it was held to, though the map held that count already', () => {
    const asked: number[] = [];
    const stepper = createStepper(editorMessages.players.start, {
      key: 'radius',
      name: 'Promień',
      range: { max: MOST, step: 5 },
      value: MOST,
      enabled: true,
      said: '',
      // The count is the one held, so its owner draws nothing anew.
      set: (count) => {
        asked.push(count);
        return null;
      },
    });
    const field = stepper.querySelector('input') as HTMLInputElement;
    field.value = '999';
    field.dispatchEvent(new Event('change'));
    expect([field.value, asked]).toEqual([String(MOST), [MOST]]);
    expect(stepper.querySelector('.editor-fieldnote')?.textContent).toBe(`Najwyżej ${MOST}.`);
  });
});
