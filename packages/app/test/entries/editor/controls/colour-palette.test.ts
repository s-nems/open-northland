// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createColourPalette,
  type PaletteColour,
} from '../../../../src/entries/editor/controls/colour-palette.js';
import { KEY_ATTRIBUTE } from '../../../../src/entries/editor/shell/control-key.js';
import { focusArrivesBy, pressOnFocus } from '../../../support/keyboard-focus.js';

/** The swatches a row holds in these tests, and a row's height in pixels. */
const ACROSS = 4;
const ROW_HEIGHT = 36;
const KEY = 'seat.1.colour';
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
  palette.show(colours(), chosen, KEY);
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
    palette.show([...colours()].reverse(), 'red', KEY);
    swatches[0]?.click();
    expect(picked).toEqual(['red', 'purple']);
    expect(palette.element.querySelectorAll('button')).toHaveLength(IDS.length);
  });

  it('is one tab stop at the chosen colour, which alone carries the key', () => {
    const { palette, swatches } = openPalette('yellow');
    const stops = () =>
      swatches.filter((swatch) => swatch.tabIndex === 0).map((swatch) => swatch.getAttribute('aria-label'));
    const keyed = () => [...palette.element.querySelectorAll(`[${KEY_ATTRIBUTE}="${KEY}"]`)];
    expect(stops()).toEqual(['yellow']);
    expect(keyed()).toEqual([swatches[2]]);
    palette.show(colours({ yellow: '2' }), 'green', KEY);
    expect(stops()).toEqual(['green']);
    expect(keyed()).toEqual([swatches[4]]);
    expect(swatches[2]?.textContent).toBe('2');
  });

  it('walks its rows with the arrows without picking', () => {
    const { picked, swatches } = openPalette('red');
    focusArrivesBy('keyboard');
    swatches[1]?.focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(swatches[1 + ACROSS]);
    pressOnFocus('ArrowLeft');
    expect(document.activeElement).toBe(swatches[ACROSS]);
    expect(swatches.filter((swatch) => swatch.tabIndex === 0)).toEqual([swatches[ACROSS]]);
    expect(picked).toEqual([]);
  });
});
