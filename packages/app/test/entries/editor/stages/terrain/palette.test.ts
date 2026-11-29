// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import {
  createGroundPalette,
  groupedGrounds,
  RECENT_GROUNDS,
  withRecent,
} from '../../../../../src/entries/editor/stages/terrain/palette.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const GROUNDS = ['ice 2x2', 'meadow green', 'meadow dark', 'moss', 'sand 2x2', 'misc'];

async function palette() {
  const words = (await loadEditorMessages('pol')).terrain;
  const picked: string[] = [];
  const left: string[] = [];
  const view = createGroundPalette(words, GROUNDS, {
    pick: (ground) => picked.push(ground),
    play: (ground) => (ground === 'meadow green' ? 'W grze: chodzenie i budowa' : ''),
    waterTool: { names: ['water shallow'], open: () => left.push('water') },
    leave: () => left.push('tools'),
  });
  document.body.append(view.element);
  const search = view.element.querySelector<HTMLInputElement>('input');
  if (search === null) throw new Error('the palette has no search');
  const type = (text: string): void => {
    search.value = text;
    search.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const shown = (): string[] =>
    [...view.element.querySelectorAll<HTMLElement>('.editor-palette__groups .editor-swatch')]
      .filter((swatch) => !swatch.hidden)
      .map((swatch) => swatch.textContent ?? '');
  return { view, picked, left, search, type, shown };
}

afterEach(() => document.body.replaceChildren());

describe('the ground palette', () => {
  it('groups the grounds as the interface lists them, a ground no group names last', () => {
    expect(groupedGrounds(GROUNDS)).toEqual([
      { id: 'land', materials: ['meadow green', 'meadow dark'] },
      { id: 'sand', materials: ['ice 2x2'] },
      { id: 'beach', materials: ['sand 2x2'] },
      { id: 'void', materials: ['misc'] },
      { id: 'other', materials: ['moss'] },
    ]);
  });

  it('keeps the grounds painted with last, the newest first', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(withRecent(six, 'c')).toEqual(['c', 'a', 'b', 'd', 'e', 'f']);
    expect(withRecent(six, 'g')).toEqual(['g', 'a', 'b', 'c', 'd', 'e']);
    expect(withRecent(six, 'g')).toHaveLength(RECENT_GROUNDS);
  });

  it("names a ground in the editor's words, with the material and what the game does with it in its tooltip", async () => {
    const { view } = await palette();
    const meadow = view.element.querySelector<HTMLElement>('[data-ground="meadow green"]');
    expect(meadow?.textContent).toBe('Łąka');
    expect(meadow?.dataset.tip).toBe('Łąka (meadow green). W grze: chodzenie i budowa.');
  });

  it("searches by the ground's name and by its material, and says when nothing matches", async () => {
    const { view, type, shown } = await palette();
    type('łąk');
    expect(shown()).toEqual(['Łąka', 'Ciemna łąka']);
    // Without Polish marks and in any case.
    type('LAKA ciemna');
    expect(shown()).toEqual(['Ciemna łąka']);
    type('2X2');
    expect(shown()).toEqual(['Lód', 'Piasek plaży']);
    type('granit');
    expect(shown()).toEqual([]);
    expect(view.element.textContent).toContain('Żadne podłoże nie pasuje do „granit”.');
  });

  it('lights the chosen ground and lists the recent ones, which pick as the others do', async () => {
    const { view, picked } = await palette();
    view.show('sand 2x2', ['sand 2x2', 'misc']);
    const pressed = [...view.element.querySelectorAll('[aria-pressed="true"]')].map(
      (swatch) => swatch.textContent,
    );
    expect(pressed).toEqual(['Piasek plaży', 'Piasek plaży']);
    const recent = view.element.querySelectorAll<HTMLElement>('.editor-palette__recent-row .editor-swatch');
    expect([...recent].map((swatch) => swatch.textContent)).toEqual(['Piasek plaży', 'Pustka']);
    recent[1]?.click();
    expect(picked).toEqual(['misc']);
  });

  it('points a search for water at the „Woda” tool when no ground matches', async () => {
    const { view, left, type } = await palette();
    type('plytka woda');
    expect(view.element.textContent).toContain('Wodę maluje narzędzie „Woda”.');
    view.element.querySelector<HTMLElement>('.editor-palette__water button')?.click();
    expect(left).toEqual(['water']);
    type('pustka');
    expect(view.element.querySelector<HTMLElement>('.editor-palette__water')?.hidden).toBe(true);
  });

  it('empties the search on Esc and then leaves it for the tools, never for the page', async () => {
    const { left, search, type } = await palette();
    search.focus();
    type('lod');
    const pressEscape = (): boolean =>
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    pressEscape();
    expect([search.value, left]).toEqual(['', []]);
    pressEscape();
    expect(left).toEqual(['tools']);
  });

  it('folds a group at its name, which says how many grounds it holds', async () => {
    const { view } = await palette();
    const land = view.element.querySelector<HTMLDetailsElement>('.editor-palette__group');
    expect(land?.querySelector('summary')?.textContent).toBe('Ląd2');
    expect(land?.open).toBe(true);
  });
});
