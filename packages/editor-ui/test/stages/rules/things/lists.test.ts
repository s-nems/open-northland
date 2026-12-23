// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createThingLists } from '../../../../src/stages/rules/things/lists.js';
import { stubRulesLayout, VIEW_HEIGHT } from '../../../support/rules-stage.js';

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

  it('leads from the search into the list with the down arrow, but not with an input method’s', () => {
    const { made } = lists(3);
    const search = made.element.querySelector<HTMLInputElement>('input[type="search"]');
    search?.focus();
    const down = (isComposing: boolean) =>
      search?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing }));
    down(true);
    expect(document.activeElement).toBe(search);
    down(false);
    expect((document.activeElement as HTMLElement | null)?.dataset.id).toBe('p1');
  });
});
