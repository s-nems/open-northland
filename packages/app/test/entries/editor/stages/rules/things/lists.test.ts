// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createThingLists } from '../../../../../../src/entries/editor/stages/rules/things/lists.js';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';
import { stubRulesLayout, VIEW_HEIGHT } from '../../../../../support/rules-stage.js';

const SECTION = {
  title: 'Obszary',
  label: 'Obszary mapy',
  add: 'Dodaj',
  addTip: 'Dodaj obszar',
  none: 'Brak.',
};
/** A list's row height and the margin it draws past its view, in design px, as the lists draw them. */
const ROW_PX = 48;
const MARGIN_PX = 160;

function lists(count: number) {
  const chosen: string[] = [];
  const made = createThingLists<'area'>({
    kinds: ['area'],
    sections: { area: SECTION },
    row: (_kind, id) => ({ name: id, detail: '', state: '' }),
    choose: (id) => chosen.push(id),
    add: () => {},
  });
  document.body.append(made.element);
  const ids = Array.from({ length: count }, (_, n) => `a${n + 1}`);
  made.show('area', ids, null, null);
  const scroller = made.element.querySelector<HTMLElement>('.editor-things__scroll') as HTMLElement;
  const drawn = () =>
    [...made.element.querySelectorAll<HTMLElement>('.editor-things__row')].map((row) => row.dataset.id);
  return { made, ids, chosen, scroller, drawn };
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the lists of a tab of things', () => {
  it('draws the rows in view and a margin, and counts the list in its heading', () => {
    const { made, scroller, drawn } = lists(60_000);
    const inView = Math.ceil((VIEW_HEIGHT + MARGIN_PX) / ROW_PX);
    expect(drawn()).toHaveLength(inView);
    expect(made.element.querySelector('.editor-things__count')?.textContent).toBe('60000');
    scroller.scrollTop = 1000 * ROW_PX;
    scroller.dispatchEvent(new Event('scroll'));
    const first = 1000 - Math.ceil(MARGIN_PX / ROW_PX);
    // The list's one tab stop, its first row while none is chosen, stays drawn before the rows in view.
    expect(drawn().slice(0, 2)).toEqual(['a1', `a${first + 1}`]);
    expect(drawn().length).toBeLessThan(inView + Math.ceil(MARGIN_PX / ROW_PX) + 2);
  });

  it('walks to the ends and a page with the keyboard, the row it stands on drawn and focused', () => {
    const { made, chosen, scroller } = lists(60_000);
    focusArrivesBy('keyboard');
    made.element.querySelector<HTMLElement>('.editor-things__row')?.focus();
    expect(pressOnFocus('End')).toBe(true);
    expect([chosen.at(-1), (document.activeElement as HTMLElement).dataset.id]).toEqual(['a60000', 'a60000']);
    pressOnFocus('Home');
    pressOnFocus('PageDown');
    const page = Math.floor(VIEW_HEIGHT / ROW_PX);
    expect((document.activeElement as HTMLElement).dataset.id).toBe(`a${page + 1}`);
    // Scrolled far away, the row the keyboard stands on stays and keeps it.
    scroller.scrollTop = 30_000 * ROW_PX;
    scroller.dispatchEvent(new Event('scroll'));
    expect((document.activeElement as HTMLElement).dataset.id).toBe(`a${page + 1}`);
  });

  it('hands the keyboard to the next row when the row it stood on goes', () => {
    const { made, ids } = lists(10);
    focusArrivesBy('keyboard');
    const third = [...made.element.querySelectorAll<HTMLElement>('.editor-things__row')][2];
    third?.focus();
    made.show(
      'area',
      ids.filter((id) => id !== 'a3'),
      null,
      null,
    );
    expect((document.activeElement as HTMLElement).dataset.id).toBe('a4');
  });

  it('refuses „Dodaj” with its reason as the tooltip', () => {
    const { made, ids } = lists(2);
    made.show('area', ids, 'a1', 'Lista jest pełna.');
    const add = made.element.querySelector<HTMLElement>('.editor-things__head .on-button');
    expect([add?.getAttribute('aria-disabled'), add?.dataset.tip]).toEqual(['true', 'Lista jest pełna.']);
  });
});
