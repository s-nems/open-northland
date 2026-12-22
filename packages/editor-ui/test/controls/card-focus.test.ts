// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { keepingCardFocus } from '../../src/controls/card-focus.js';

it('keeps the keyboard on the button of its card, on the card in the place of one that went, or on the fallback', () => {
  const list = document.body.appendChild(document.createElement('div'));
  const fallback = document.body.appendChild(document.createElement('input'));
  const draw = (...ids: string[]) =>
    keepingCardFocus(
      list,
      { cards: 'article', keyOf: (card) => card.id, buttons: 'button' },
      fallback,
      () => {
        list.innerHTML = ids
          .map((id) => `<article id="${id}"><button>open</button><button>remove</button></article>`)
          .join('');
      },
    );
  const held = (): string =>
    `${document.activeElement?.closest('article')?.id} ${document.activeElement?.textContent}`;
  draw('a', 'b', 'c');
  expect(document.activeElement).toBe(document.body);
  list.querySelector<HTMLElement>('#b button:last-child')?.focus();
  draw('b', 'a', 'c');
  expect(held()).toBe('b remove');
  draw('a', 'c');
  expect(held()).toBe('a remove');
  draw();
  expect(document.activeElement).toBe(fallback);
});
