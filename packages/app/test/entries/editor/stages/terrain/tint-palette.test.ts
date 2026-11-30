// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import {
  createTintPalette,
  sampleGrounds,
  tintEffect,
} from '../../../../../src/entries/editor/stages/terrain/tint-palette.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

afterEach(() => document.body.replaceChildren());

describe('what a tint does', () => {
  it('groups a colour by its hue where it has one, else by its lightness', () => {
    const of = (colour: number) => {
      const { group, light, hue } = tintEffect(colour);
      return [group, light, hue];
    };
    expect(of(0x404040)).toEqual(['darker', 'darker', null]);
    expect(of(0xa0a0a0)).toEqual(['brighter', 'brighter', null]);
    expect(of(0xc08040)).toEqual(['warmer', 'same', 'orange']);
    expect(of(0x6070a0)).toEqual(['cooler', 'darker', 'blue']);
    expect(of(0x60a060)).toEqual(['other', 'darker', 'green']);
    expect(of(0x828080)).toEqual(['other', 'same', null]);
  });
});

describe('the palette of „Barwa”', () => {
  it('lists a group the equally light first, then the darker, then the brighter, each mildest first', async () => {
    const words = (await loadEditorMessages('pol')).terrain;
    const palette = createTintPalette(words, { pick: () => undefined, showOn: () => undefined });
    document.body.append(palette.element);
    // Entry 0 is neutral; the rest are orange: as light, brighter, darker, brighter, darker.
    palette.setTable([0x808080, 0xc08040, 0xa89070, 0x907050, 0xc0a080, 0x806040]);
    const warmer = [...palette.element.querySelectorAll<HTMLElement>('.editor-tints__group')].find(
      (group) => group.querySelector('h4')?.textContent === words.tint.groups.warmer,
    );
    const entries = [...(warmer?.querySelectorAll<HTMLElement>('.editor-swatch') ?? [])].map((swatch) =>
      Number(swatch.dataset.tint),
    );
    expect(entries).toEqual([1, 3, 5, 2, 4]);
  });
});

describe('the grounds the tints are shown on', () => {
  const common = Array.from({ length: 12 }, (_, at) => `ground ${at}`);

  it('offers one row of the commonest, with a rarer shown ground in the last place', () => {
    expect(sampleGrounds(common, 'ground 3')).toEqual(common.slice(0, 10));
    expect(sampleGrounds(common, 'ground 11')).toEqual([...common.slice(0, 9), 'ground 11']);
  });
});
