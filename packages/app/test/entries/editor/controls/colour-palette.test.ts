// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createColourPalette,
  createColourPick,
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

  it('is one tab stop at the chosen colour, and marks a worn one with its wearer', () => {
    const { palette, swatches } = openPalette('yellow');
    const stops = () =>
      swatches.filter((swatch) => swatch.tabIndex === 0).map((swatch) => swatch.getAttribute('aria-label'));
    expect(stops()).toEqual(['yellow']);
    palette.show(colours({ yellow: '2' }), 'green');
    expect(stops()).toEqual(['green']);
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

  it('a pick opens its palette from the button that carries the key, and a choice closes it there', () => {
    const picked: Id[] = [];
    const pick = createColourPick<Id>(
      () => document.body,
      'Kolor',
      (id) => picked.push(id),
    );
    document.body.append(pick.element);
    pick.show(colours(), 'red', 'Kolor gracza 1', KEY);
    expect(pick.element.getAttribute(KEY_ATTRIBUTE)).toBe(KEY);
    expect(pick.element.getAttribute('aria-label')).toBe('Kolor gracza 1: red');
    pick.element.focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    const panel = pick.popover();
    expect(panel).not.toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('red');
    panel?.body.querySelectorAll<HTMLButtonElement>('button')[3]?.click();
    expect([picked, pick.popover(), document.activeElement]).toEqual([['cyan'], null, pick.element]);
  });
});
