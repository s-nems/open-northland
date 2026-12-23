// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createColourPalette, type PaletteColour } from '../../src/controls/colour-palette.js';

/** The swatches a row holds in these tests, and a row's height in pixels. */
const ACROSS = 4;
const ROW_HEIGHT = 36;
const IDS = ['blue', 'red', 'yellow', 'cyan', 'green', 'purple'] as const;
type Id = (typeof IDS)[number];

const colours = (worn: Partial<Record<Id, string>> = {}): PaletteColour<Id>[] =>
  IDS.map((id) => ({
    id,
    fill: '#000',
    ink: '#fff',
    name: id,
    ...(worn[id] === undefined ? {} : { mark: worn[id] }),
  }));

function openPalette(chosen: Id) {
  const picked: Id[] = [];
  const palette = createColourPalette<Id>('Kolor gracza 1', (id) => picked.push(id));
  document.body.append(palette.element);
  palette.show(colours(), chosen);
  const swatches = [...palette.element.querySelectorAll<HTMLButtonElement>('button')];
  // jsdom lays nothing out: each swatch stands on the row its place gives it.
  for (const [at, swatch] of swatches.entries())
    Object.defineProperty(swatch, 'offsetTop', { value: Math.floor(at / ACROSS) * ROW_HEIGHT });
  return { palette, picked, swatches };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('a colour palette', () => {
  it('picks the clicked colour, also once its swatches are shown again in another order', () => {
    const { palette, picked, swatches } = openPalette('blue');
    swatches[1]?.click();
    palette.show([...colours()].reverse(), 'red');
    swatches[0]?.click();
    expect(picked).toEqual(['red', 'purple']);
    expect(palette.element.querySelectorAll('button')).toHaveLength(IDS.length);
  });
});
