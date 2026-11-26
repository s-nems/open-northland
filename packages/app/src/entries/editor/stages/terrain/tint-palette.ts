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
const CHANNEL_SHIFTS = [RED_SHIFT, GREEN_SHIFT, 0] as const;
/** The swatches a row of the palette holds. An editor design value. */
const TINT_COLUMNS = 10;
/** How far a tint's mean multiplier strays from neutral before it counts as darker or brighter, and how
 *  far its channels stray from each other before it has a hue. Editor design values. */
const LIGHT_STEP = 0.04;
const HUE_STEP = 0.06;
const FULL_TURN = 360;
const HUE_SIXTH = 60;

type TintWords = EditorMessages['terrain']['tint'];
export type TintGroup = keyof TintWords['groups'];
type TintLight = keyof TintWords['light'];
type TintHue = keyof TintWords['hues'];

/** The hues by the start of their arc, in degrees: red wraps round. Editor design values. */
const HUE_ARCS: readonly (readonly [from: number, hue: TintHue])[] = [
  [15, 'orange'],
  [45, 'yellow'],
  [70, 'green'],
  [170, 'cyan'],
  [200, 'blue'],
  [260, 'purple'],
  [300, 'pink'],
  [345, 'red'],
];
const WARM: ReadonlySet<TintHue> = new Set(['red', 'orange', 'yellow']);
const COOL: ReadonlySet<TintHue> = new Set(['cyan', 'blue', 'purple']);
/** The palette's groups, in its order. */
export const TINT_GROUPS: readonly TintGroup[] = ['darker', 'brighter', 'warmer', 'cooler', 'other'];

/** What a table colour does to the ground it multiplies: its group, its lightness and hue, and the
 *  mean of its multipliers and its hue angle, which order it in the group. */
export interface TintEffect {
  readonly group: TintGroup;
  readonly light: TintLight;
  readonly hue: TintHue | null;
  readonly mean: number;
  readonly angle: number;
}

export function tintEffect(colour: number): TintEffect {
  const [r, g, b] = CHANNEL_SHIFTS.map(
    (shift) => ((colour >>> shift) & CHANNEL_MAX) / NEUTRAL_CHANNEL - 1,
  ) as [number, number, number];
  const mean = (r + g + b) / 3;
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  const light: TintLight = mean < -LIGHT_STEP ? 'darker' : mean > LIGHT_STEP ? 'brighter' : 'same';
  const spread = most - least;
  let angle = 0;
  if (spread > 0) {
    const sixth = most === r ? (g - b) / spread : most === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
    angle = (sixth * HUE_SIXTH + FULL_TURN) % FULL_TURN;
  }
  const hue =
    spread < HUE_STEP ? null : ([...HUE_ARCS].reverse().find(([from]) => angle >= from)?.[1] ?? 'red');
  const group: TintGroup =
    hue === null
      ? light === 'same'
        ? 'other'
        : light
      : WARM.has(hue)
        ? 'warmer'
        : COOL.has(hue)
          ? 'cooler'
          : 'other';
  return { group, light, hue, mean, angle };
}

/** What a tint does, in words: its lightness, and its hue where it has one. */
export function tintEffectText(words: TintWords, { light, hue }: TintEffect): string {
  return hue === null
    ? words.light[light]
    : formatMessage(words.effect, { light: words.light[light], hue: words.hues[hue] });
}

/**
 * The entries the palette offers (UI.md "Teren", „Barwa”): one per colour of entries 1 to 255 other
 * than the neutral colour of entry 0, each the lowest entry of its colour, by their group and, in a
 * group, from dark to bright and round the hues.
 */
function tintSwatches(
  palette: readonly number[],
): readonly { readonly entry: number; readonly effect: TintEffect }[] {
  const neutral = palette[NO_TINT];
  const seen = new Set<number | undefined>([neutral]);
  const swatches: { entry: number; effect: TintEffect }[] = [];
  for (let entry = NO_TINT + 1; entry < palette.length; entry++) {
    const colour = palette[entry];
    if (colour === undefined || seen.has(colour)) continue;
    seen.add(colour);
    swatches.push({ entry, effect: tintEffect(colour) });
  }
  return swatches.sort(
    (a, b) =>
      TINT_GROUPS.indexOf(a.effect.group) - TINT_GROUPS.indexOf(b.effect.group) ||
      a.effect.mean - b.effect.mean ||
      a.effect.angle - b.effect.angle,
  );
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
function tintedSample(sample: number, colour: number): number {
  let tinted = 0;
  for (const shift of CHANNEL_SHIFTS) {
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

/** The ground the swatches are shown on: its colour and its name. */
export interface TintSample {
  readonly colour: number;
  readonly ground: string;
}

export interface TintPalette {
  readonly element: HTMLElement;
  /** Light the swatch of `chosen` and list `recent` under „Ostatnie”. */
  show(chosen: number, recent: readonly number[]): void;
  /** The game's colour table, null when the content has none. */
  setTable(palette: readonly number[] | null): void;
  /** The ground each swatch is multiplied over, as the game multiplies the lit ground. */
  setSample(sample: TintSample): void;
  /** The entry the palette offers first, `NO_TINT` before the table is read. */
  first(): number;
}

/**
 * The palette of „Barwa” (UI.md "Teren"): the tints painted with last, „Bez barwy”, and a swatch per
 * colour of the game's table in groups by what it does, each its colour multiplied over the ground
 * under the pointer, named by what it does with the entry in its tooltip. The swatches are one tab stop
 * walked with the arrows.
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
  const list = element('div', 'editor-tints__groups');
  list.setAttribute('role', 'toolbar');
  list.setAttribute('aria-label', own.palette);
  const note = element('p', 'editor-note editor-tints__note');
  root.append(recentLine, none, list, note);

  let colours: readonly number[] = [];
  let offered: readonly { readonly entry: number; readonly effect: TintEffect }[] = [];
  let sample: TintSample = { colour: 0, ground: '' };
  let chosen = NO_TINT;
  let recent: readonly number[] = [];
  const labelOf = (entry: number): string =>
    formatMessage(own.swatch, { effect: tintEffectText(own, tintEffect(colours[entry] ?? 0)), entry });
  const paint = (swatch: HTMLElement): void => {
    const entry = Number(swatch.dataset.tint);
    const chip = swatch.firstElementChild;
    if (chip instanceof HTMLElement)
      setColourVar(chip, '--editor-ground', tintedSample(sample.colour, colours[entry] ?? 0));
  };
  const swatchOf = (entry: number): HTMLButtonElement => {
    const swatch = button('editor-swatch editor-swatch--tint');
    swatch.dataset.tint = String(entry);
    swatch.tabIndex = -1;
    const label = labelOf(entry);
    swatch.setAttribute('aria-label', label);
    setTip(swatch, label);
    swatch.append(element('i', 'editor-swatch__chip'));
    paint(swatch);
    setAttribute(swatch, 'aria-pressed', String(entry === chosen));
    swatch.addEventListener('click', () => pick(entry));
    return swatch;
  };
  const writeNote = (): void => {
    if (colours.length === 0) write(note, own.unavailable);
    else write(note, formatMessage(own.count, { count: offered.length, ground: sample.ground }));
  };
  const draw = (): void => {
    const held =
      document.activeElement instanceof HTMLElement ? document.activeElement.dataset.tint : undefined;
    const inRecent = held !== undefined && recentRow.contains(document.activeElement);
    recentRow.replaceChildren(...recent.map(swatchOf));
    setHidden(recentEmpty, recent.length > 0);
    setAttribute(none, 'aria-pressed', String(chosen === NO_TINT));
    for (const swatch of list.querySelectorAll<HTMLButtonElement>('.editor-swatch'))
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
    for (const holder of list.querySelectorAll('.editor-palette__swatches')) {
      const tiles = [...holder.querySelectorAll<HTMLButtonElement>('.editor-swatch')];
      for (let from = 0; from < tiles.length; from += TINT_COLUMNS)
        all.push(tiles.slice(from, from + TINT_COLUMNS));
    }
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
    setTable(palette) {
      colours = palette ?? [];
      offered = palette === null ? [] : tintSwatches(palette);
      const sections = TINT_GROUPS.flatMap((group) => {
        const entries = offered.filter((swatch) => swatch.effect.group === group);
        if (entries.length === 0) return [];
        const title = element('h4', 'editor-terrain__label');
        write(title, own.groups[group]);
        const holder = element('div', 'editor-palette__swatches editor-tints__grid');
        holder.append(...entries.map(({ entry }) => swatchOf(entry)));
        const section = element('section', 'editor-tints__group');
        section.append(title, holder);
        return [section];
      });
      list.replaceChildren(...sections);
      writeNote();
      draw();
    },
    setSample(next) {
      if (next.colour === sample.colour && next.ground === sample.ground) return;
      sample = next;
      for (const swatch of root.querySelectorAll<HTMLElement>('.editor-swatch')) paint(swatch);
      writeNote();
    },
    first: () => offered[0]?.entry ?? NO_TINT,
  };
}
