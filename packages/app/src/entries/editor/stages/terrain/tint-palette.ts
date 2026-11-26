import { NO_TINT } from '@open-northland/editor/terrain';
import {
  button,
  element,
  setAttribute,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { RECENT_GROUNDS } from './palette.js';

/** A channel of the colour table multiplies the lit ground by its value over this, so 128 is neutral. */
const NEUTRAL_CHANNEL = 128;
const CHANNEL_MAX = 255;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
/** The swatches a row of the palette holds. An editor design value. */
const TINT_COLUMNS = 10;

/**
 * The entries a swatch stands for (UI.md "Teren", „Barwa”): one per colour of entries 1 to 255 other
 * than the neutral colour of entry 0, each the lowest entry of its colour.
 */
export function tintSwatches(palette: readonly number[]): readonly number[] {
  const neutral = palette[NO_TINT];
  const seen = new Set<number | undefined>([neutral]);
  const entries: number[] = [];
  for (let entry = NO_TINT + 1; entry < palette.length; entry++) {
    const colour = palette[entry];
    if (seen.has(colour)) continue;
    seen.add(colour);
    entries.push(entry);
  }
  return entries;
}

/** The swatch that stands for the colour of `entry`: the lowest entry of that colour, or `NO_TINT`
 *  for the neutral one. */
export function swatchEntryOf(palette: readonly number[], entry: number): number {
  const colour = palette[entry];
  if (colour === undefined || colour === palette[NO_TINT]) return NO_TINT;
  return palette.indexOf(colour);
}

/** `sample`, a `0xRRGGBB` ground colour, multiplied by the table's `colour` as the game multiplies the
 *  lit ground by it. */
export function tintedSample(sample: number, colour: number): number {
  let tinted = 0;
  for (const shift of [RED_SHIFT, GREEN_SHIFT, 0]) {
    const channel =
      (((sample >>> shift) & CHANNEL_MAX) * ((colour >>> shift) & CHANNEL_MAX)) / NEUTRAL_CHANNEL;
    tinted |= Math.min(CHANNEL_MAX, Math.round(channel)) << shift;
  }
  return tinted;
}

/** `recent` with `entry` put first, the oldest dropped past the row's length. */
export function withRecentTint(recent: readonly number[], entry: number): readonly number[] {
  return [entry, ...recent.filter((other) => other !== entry)].slice(0, RECENT_GROUNDS);
}

export interface TintPalette {
  readonly element: HTMLElement;
  /** Light the swatch of `chosen` and list `recent` under „Ostatnie”. */
  show(chosen: number, recent: readonly number[]): void;
  /** The game's colour table, null when the content has none, and the ground colour each swatch is
   *  multiplied over. */
  setTable(palette: readonly number[] | null, sample: number): void;
}

/**
 * The palette of „Barwa” (UI.md "Teren"): the tints painted with last, „Bez barwy”, and a swatch per
 * colour of the game's table, each its colour multiplied over a ground sample with the entry in its
 * tooltip. The swatches are one tab stop walked with the arrows.
 */
export function createTintPalette(
  words: EditorMessages['terrain'],
  pick: (entry: number) => void,
): TintPalette {
  const own = words.tint;
  const root = element('div', 'editor-palette editor-tints');
  const recentLine = element('div', 'editor-palette__recent');
  const recentLabel = element('h4', 'editor-terrain__label');
  write(recentLabel, words.palette.recent);
  const recentRow = element('div', 'editor-palette__recent-row');
  const recentEmpty = element('p', 'editor-note');
  write(recentEmpty, own.recentEmpty);
  recentLine.append(recentLabel, recentRow, recentEmpty);
  const none = button('on-button editor-tints__none');
  write(none, own.none);
  setTip(none, own.noneTip);
  none.addEventListener('click', () => pick(NO_TINT));
  const grid = element('div', 'editor-palette__swatches editor-tints__grid');
  grid.setAttribute('role', 'toolbar');
  grid.setAttribute('aria-label', own.palette);
  const note = element('p', 'editor-note');
  root.append(recentLine, none, grid, note);

  let colours: readonly number[] = [];
  let sample = 0;
  let chosen = NO_TINT;
  const swatchOf = (entry: number): HTMLButtonElement => {
    const swatch = button('editor-swatch editor-swatch--tint');
    swatch.dataset.tint = String(entry);
    swatch.tabIndex = -1;
    const label = formatMessage(own.swatch, { entry });
    swatch.setAttribute('aria-label', label);
    setTip(swatch, label);
    const chip = element('i', 'editor-swatch__chip');
    setColourVar(chip, '--editor-ground', tintedSample(sample, colours[entry] ?? 0));
    swatch.append(chip);
    setAttribute(swatch, 'aria-pressed', String(entry === chosen));
    swatch.addEventListener('click', () => pick(entry));
    return swatch;
  };
  let recent: readonly number[] = [];
  const draw = (): void => {
    const held =
      document.activeElement instanceof HTMLElement ? document.activeElement.dataset.tint : undefined;
    const inRecent = held !== undefined && recentRow.contains(document.activeElement);
    recentRow.replaceChildren(...recent.map(swatchOf));
    setHidden(recentEmpty, recent.length > 0);
    setAttribute(none, 'aria-pressed', String(chosen === NO_TINT));
    for (const swatch of grid.querySelectorAll<HTMLButtonElement>('.editor-swatch'))
      setAttribute(swatch, 'aria-pressed', String(swatch.dataset.tint === String(chosen)));
    enter();
    // A recent tint under the keyboard keeps it: its swatch is made again.
    if (inRecent) recentRow.querySelector<HTMLButtonElement>(`[data-tint="${held}"]`)?.focus();
  };

  /** The swatches by the lines they stand in. */
  const lines = (): HTMLButtonElement[][] => {
    const all: HTMLButtonElement[][] = [];
    const inRecent = [...recentRow.querySelectorAll<HTMLButtonElement>('.editor-swatch')];
    if (inRecent.length > 0) all.push(inRecent);
    const tiles = [...grid.querySelectorAll<HTMLButtonElement>('.editor-swatch')];
    for (let from = 0; from < tiles.length; from += TINT_COLUMNS)
      all.push(tiles.slice(from, from + TINT_COLUMNS));
    return all;
  };
  /** The keyboard enters the swatches at the chosen one, else at the first. */
  const enter = (): void => {
    const held = document.activeElement;
    if (held instanceof HTMLElement && held.classList.contains('editor-swatch') && root.contains(held))
      return;
    const all = lines().flat();
    const door = all.find((tile) => tile.dataset.tint === String(chosen)) ?? all[0];
    for (const tile of all) tile.tabIndex = tile === door ? 0 : -1;
  };
  // A swatch the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(root);
  root.addEventListener('keydown', (event) => {
    const focused = event.target;
    if (!(focused instanceof HTMLButtonElement) || !keyboardFocused(event)) return;
    const all = lines();
    let at: GridPlace | null = null;
    for (const [line, tiles] of all.entries()) {
      const column = tiles.indexOf(focused);
      if (column >= 0) at = { line, column };
    }
    if (at === null) return;
    const next = gridWalk(
      event,
      at,
      all.map((tiles) => tiles.length),
    );
    const tile = next === null ? undefined : all[next.line]?.[next.column];
    if (tile === undefined) return;
    event.preventDefault();
    focused.tabIndex = -1;
    tile.tabIndex = 0;
    tile.focus();
  });

  return {
    element: root,
    show(next, nextRecent) {
      chosen = next;
      recent = nextRecent;
      draw();
    },
    setTable(palette, ground) {
      colours = palette ?? [];
      sample = ground;
      const entries = palette === null ? [] : tintSwatches(palette);
      grid.replaceChildren(...entries.map(swatchOf));
      write(note, palette === null ? own.unavailable : formatMessage(own.count, { count: entries.length }));
      draw();
    },
  };
}
