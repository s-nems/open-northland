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
  const view = createGroundPalette(words, GROUNDS, (ground) => picked.push(ground));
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
  return { view, picked, type, shown };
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

  it("names a ground in the editor's words, with the material in its tooltip", async () => {
    const { view } = await palette();
    const meadow = view.element.querySelector<HTMLElement>('[data-ground="meadow green"]');
    expect(meadow?.textContent).toBe('Łąka');
    expect(meadow?.dataset.tip).toBe('Łąka (meadow green)');
  });

  it("searches by the ground's name and by its material, and says when nothing matches", async () => {
    const { view, type, shown } = await palette();
    type('łąk');
    expect(shown()).toEqual(['Łąka', 'Ciemna łąka']);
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
});
