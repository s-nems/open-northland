// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import { createGroundPalette } from '../../../src/stages/terrain/palette.js';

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
  it("searches by the ground's name and by its material, and says when nothing matches", async () => {
    const { view, type, shown } = await palette();
    type('łąk');
    expect(shown()).toEqual(['Łąka', 'Ciemna łąka']);
    // Without Polish marks and in any case.
    type('LAKA ciemna');
    expect(shown()).toEqual(['Ciemna łąka']);
    type('2X2');
    expect(shown()).toEqual(['Piasek plaży', 'Lód']);
    type('granit');
    expect(shown()).toEqual([]);
    expect(view.element.textContent).toContain('Żadne podłoże nie pasuje do „granit”.');
  });
});
