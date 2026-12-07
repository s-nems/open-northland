// @vitest-environment jsdom

import { NEUTRAL_TINT } from '@open-northland/data';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTintPalette,
  distinctSamples,
  OFFERED_SAMPLES,
  sampleGrounds,
} from '../../../src/editor/tints/tint-palette.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

afterEach(() => document.body.replaceChildren());

describe('the palette of „Barwa”', () => {
  it('lists a group the equally light first, then the darker, then the brighter, each mildest first', async () => {
    const words = (await loadEditorMessages('pol')).terrain;
    const palette = createTintPalette(words, { pick: () => undefined, showOn: () => undefined });
    document.body.append(palette.element);
    // Entry 0 is neutral; the rest are orange: as light, brighter, darker, brighter, darker.
    const [asLight, brighter, darker, brightest, darkest] = [
      0xc08040, 0xa89070, 0x907050, 0xc0a080, 0x806040,
    ];
    palette.setTable([NEUTRAL_TINT, asLight, brighter, darker, brightest, darkest]);
    const warmer = [...palette.element.querySelectorAll<HTMLElement>('.editor-tints__group')].find(
      (group) => group.querySelector('h4')?.textContent === words.tint.groups.warmer,
    );
    const colours = [...(warmer?.querySelectorAll<HTMLElement>('.editor-swatch') ?? [])].map((swatch) =>
      Number(swatch.dataset.tint),
    );
    expect(colours).toEqual([asLight, darker, darkest, brighter, brightest]);
  });
});

describe('the grounds the tints are shown on', () => {
  it('offers every painted ground, those of the map first from the commonest', () => {
    const painted = ['meadow', 'sand', 'snow', 'water'];
    expect(sampleGrounds(['snow', 'meadow'], painted)).toEqual(['snow', 'meadow', 'sand', 'water']);
  });
});

describe('the samples the tints are shown on', () => {
  const colours = new Map([
    ['meadow', 0x6f9a48],
    ['meadow dark', 0x6a9444],
    ['sand', 0xd8c890],
    ['snow', 0xf0f0f0],
    ['water', 0x3060a0],
  ]);
  const colourOf = (key: string): number | undefined => colours.get(key);

  it('offers the commonest of each colour, one alike to another left out, and one not read yet', () => {
    const candidates = ['meadow', 'meadow dark', 'sand', 'unread', 'water'];
    expect(distinctSamples(candidates, colourOf, 'meadow')).toEqual(['meadow', 'sand', 'water']);
  });

  it('keeps the pinned sample among them, and offers no more than a few', () => {
    expect(distinctSamples(['meadow', 'sand'], colourOf, 'meadow dark')).toEqual([
      'meadow dark',
      'meadow',
      'sand',
    ]);
    const many = Array.from({ length: OFFERED_SAMPLES * 2 }, (_, at) => `grey ${at}`);
    const greys = (key: string): number => Number(key.split(' ')[1]) * 0x202020;
    expect(distinctSamples(many, greys, '')).toHaveLength(OFFERED_SAMPLES);
  });
});
