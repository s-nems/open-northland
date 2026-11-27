// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDismissedHints } from '../../../../src/entries/editor/help/dismissed.js';
import { createHintCards } from '../../../../src/entries/editor/help/hints.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages['help']['hint'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).help.hint;
});
afterEach(() => document.body.replaceChildren());

function cards() {
  let handedOn = 0;
  const hints = createHintCards(words, createDismissedHints(undefined), () => (handedOn += 1));
  document.body.append(hints.element);
  const shows = () =>
    hints.element.hidden ? null : hints.element.querySelector('.editor-hint__text')?.textContent;
  const dismiss = () => hints.element.querySelector<HTMLButtonElement>('.editor-hint__dismiss')?.click();
  return { hints, shows, dismiss, handedOn: () => handedOn };
}

describe("a side stage's hint card", () => {
  it('leaves once the author does what it says or presses „Rozumiem”, and comes back through the help', () => {
    const { hints, shows, dismiss, handedOn } = cards();
    hints.show('terrain', true);
    expect(shows()).toBe(words.terrain);
    hints.done('terrain');
    expect(shows()).toBeNull();
    hints.show('objects', true);
    expect(shows()).toBe(words.objects);
    dismiss();
    expect([shows(), handedOn()]).toEqual([null, 1]);
    hints.show('terrain', true);
    expect(shows()).toBeNull();
    hints.showAgain();
    expect(shows()).toBe(words.terrain);
  });

  it('shows on no wide stage, nor while a side stage shows a wide table', () => {
    const { hints, shows } = cards();
    for (const [stage, side] of [
      ['rules', false],
      ['texts', false],
      ['players', false],
    ] as const) {
      hints.show(stage, side);
      expect(shows()).toBeNull();
    }
    hints.show('players', true);
    expect(shows()).toBe(words.players);
  });
});
