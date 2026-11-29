// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createThingLists } from '../../../../../../src/entries/editor/stages/rules/things/lists.js';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';
import { stubRulesLayout, VIEW_HEIGHT } from '../../../../../support/rules-stage.js';

type Kind = 'point' | 'area';
const section = (title: string) => ({
  title,
  add: { icon: '', name: title, hint: `Nowy ${title}.` },
  none: 'Brak.',
});
const WORDS = {
  label: 'Miejsca',
  search: { placeholder: 'Szukaj', label: 'Szukaj na liście', tip: 'Szukaj' },
  add: { add: 'Dodaj', tip: 'Wybierz, co dodać' },
  noMatch: 'Nic nie pasuje.',
  shownOf: '{shown} z {count}',
};
/** A row's, a heading's and an empty kind's line height and the margin the list draws past its view,
 *  in design px, as the list draws them. */
const ROW_PX = 48;
const HEADING_PX = 34;
const MARGIN_PX = 160;

function lists(points: number, areas = 0) {
  const chosen: string[] = [];
  /** What the areas' detail line says, which a test changes while the list keeps its things. */
  const said = { area: 'obszar' };
  const added: Kind[] = [];
  const made = createThingLists<Kind>({
    frame: () => document.body,
    kinds: ['point', 'area'],
    sections: { point: section('punkt'), area: section('obszar') },
    words: WORDS,
    row: (kind, id) => ({ name: id, detail: kind === 'point' ? `x ${id.slice(1)}` : said.area, state: '' }),
    choose: (id) => chosen.push(id),
    add: (kind) => added.push(kind),
  });
  document.body.append(made.element);
  const ids = { point: Array.from({ length: points }, (_, n) => `p${n + 1}`), area: [] as string[] };
  ids.area = Array.from({ length: areas }, (_, n) => `a${n + 1}`);
  const refusals: Record<Kind, string | null> = { point: null, area: null };
  const show = (current: string | null = null) =>
    made.show((kind) => ({ ids: ids[kind], refusal: refusals[kind] }), current);
  show();
  const scroller = made.element.querySelector<HTMLElement>('.editor-things__scroll') as HTMLElement;
  const search = made.element.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
  const drawn = () =>
    [...made.element.querySelectorAll<HTMLElement>('.editor-things__row')].map((row) => row.dataset.id);
  const headings = () =>
    [...made.element.querySelectorAll('.editor-things__title')].map((heading) => heading.textContent);
  const type = (text: string) => {
    search.value = text;
    search.dispatchEvent(new Event('input'));
  };
  return { made, ids, refusals, show, chosen, added, scroller, drawn, headings, type, said };
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the list of a tab of things', () => {
  it('draws the lines in view and a margin, each kind under its heading with its count', () => {
    const { scroller, drawn, headings } = lists(60_000, 2);
    const inView = Math.ceil((VIEW_HEIGHT + MARGIN_PX - HEADING_PX) / ROW_PX);
    expect(drawn()).toHaveLength(inView);
    expect(headings()).toEqual(['punkt60000']);
    scroller.scrollTop = HEADING_PX + 59_999 * ROW_PX;
    scroller.dispatchEvent(new Event('scroll'));
    // The list's one tab stop, its first row while none is chosen, stays drawn before the rows in view.
    expect(drawn().slice(0, 2)).toEqual(['p1', `p${60_000 - Math.ceil(MARGIN_PX / ROW_PX)}`]);
    expect(drawn().slice(-2)).toEqual(['a1', 'a2']);
    expect(headings()).toEqual(['obszar2']);
  });

  it('shows a kind without things under its heading as its empty line', () => {
    const { made, headings } = lists(1);
    expect(headings()).toEqual(['punkt1', 'obszar0']);
    expect(made.element.querySelector('.editor-things__line--none')?.textContent).toBe('Brak.');
  });

  it('keeps the rows whose name or detail holds the searched phrase, a kind without one left out', () => {
    const { made, drawn, headings, type, said, show } = lists(40, 2);
    type('X 3');
    // „x 3” starts 3 and 30 to 39, never 13 or 23.
    expect([drawn(), headings()]).toEqual([
      ['p3', ...Array.from({ length: 10 }, (_, n) => `p${30 + n}`)],
      ['punkt11 z 40'],
    ]);
    type('obszar');
    expect([drawn(), headings()]).toEqual([['a1', 'a2'], ['obszar2']]);
    // A row's words that change while its list keeps its things are searched anew once it shows again.
    said.area = 'smocza jama';
    show();
    type('smocza');
    expect(drawn()).toEqual(['a1', 'a2']);
    type('smok');
    expect(drawn()).toEqual([]);
    expect(made.element.querySelector<HTMLElement>('.editor-things__lists > .editor-note')?.hidden).toBe(
      false,
    );
    type('');
    expect([drawn()[0], headings()]).toEqual(['p1', ['punkt40']]);
  });

  it('walks every row past the headings, to the ends and a page, with the keyboard', () => {
    const { made, chosen, scroller } = lists(60_000, 1);
    focusArrivesBy('keyboard');
    made.element.querySelector<HTMLElement>('.editor-things__row')?.focus();
    expect(pressOnFocus('End')).toBe(true);
    expect([chosen.at(-1), (document.activeElement as HTMLElement).dataset.id]).toEqual(['a1', 'a1']);
    pressOnFocus('ArrowUp');
    expect((document.activeElement as HTMLElement).dataset.id).toBe('p60000');
    pressOnFocus('Home');
    pressOnFocus('PageDown');
    const page = Math.floor(VIEW_HEIGHT / ROW_PX);
    expect((document.activeElement as HTMLElement).dataset.id).toBe(`p${page + 1}`);
    // Scrolled far away, the row the keyboard stands on stays and keeps it.
    scroller.scrollTop = 30_000 * ROW_PX;
    scroller.dispatchEvent(new Event('scroll'));
    expect((document.activeElement as HTMLElement).dataset.id).toBe(`p${page + 1}`);
  });

  it('hands the keyboard to the next row when the row it stood on goes', () => {
    const { ids, show, made } = lists(10);
    focusArrivesBy('keyboard');
    const third = [...made.element.querySelectorAll<HTMLElement>('.editor-things__row')][2];
    third?.focus();
    ids.point = ids.point.filter((id) => id !== 'p3');
    show();
    expect((document.activeElement as HTMLElement).dataset.id).toBe('p4');
  });

  it('opens one „Dodaj” beside the search into a menu of the kinds, a refused one saying why', () => {
    const { made, refusals, show, added } = lists(2);
    refusals.area = 'Lista jest pełna.';
    show('p1');
    const add = made.element.querySelector<HTMLButtonElement>('.editor-things__add') as HTMLButtonElement;
    add.click();
    const entries = [...document.querySelectorAll<HTMLButtonElement>('.editor-things__kind')];
    expect(entries.map((entry) => [entry.textContent, entry.getAttribute('aria-disabled')])).toEqual([
      ['punktNowy punkt.', 'false'],
      ['obszarLista jest pełna.', 'true'],
    ]);
    expect(document.activeElement).toBe(entries[0]);
    focusArrivesBy('keyboard');
    entries[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(entries[1]);
    // A refused kind still goes to its caller, who says why beside „Dodaj”.
    entries[1]?.click();
    expect([added, add.getAttribute('aria-expanded'), document.activeElement]).toEqual([
      ['area'],
      'false',
      add,
    ]);
  });
});
