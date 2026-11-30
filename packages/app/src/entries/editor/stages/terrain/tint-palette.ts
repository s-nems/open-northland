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
import { tintedSample, tintMultipliers } from '../../layers/tints.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { walkStripWithArrows } from '../../shell/strip-keys.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import { groundName } from './options.js';
import { paintSwatch, RECENT_GROUNDS } from './palette.js';

/** The swatches a row of the palette holds. An editor design value. */
const TINT_COLUMNS = 10;
/** The colour a tint swatch is multiplied over where the map's pages give its ground none: a meadow's. */
const FALLBACK_SAMPLE = 0x6f9a48;
/** How far a tint's mean multiplier strays from neutral before it counts as darker or brighter, and how
 *  far its channels stray from each other before it has a hue. Editor design values. */
const LIGHT_STEP = 0.04;
const HUE_STEP = 0.06;
const FULL_TURN = 360;
const HUE_SIXTH = 60;

type TintWords = EditorMessages['terrain']['tint'];
type TintGroup = keyof TintWords['groups'];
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
const TINT_GROUPS: readonly TintGroup[] = ['darker', 'brighter', 'warmer', 'cooler', 'other'];
/** The lightnesses in the order a group lists them, so darker and brighter swatches never alternate. */
const TINT_LIGHTS: readonly TintLight[] = ['same', 'darker', 'brighter'];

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
  const [r, g, b] = tintMultipliers(colour).map((multiplier) => multiplier - 1) as [number, number, number];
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
function tintEffectText(words: TintWords, { light, hue }: TintEffect): string {
  return hue === null
    ? words.light[light]
    : formatMessage(words.effect, { light: words.light[light], hue: words.hues[hue] });
}

/** A tint as the palette names it: what table colour `colour` does, and its entry `entry`. */
export function tintName(words: TintWords, colour: number, entry: number): string {
  return formatMessage(words.swatch, { effect: tintEffectText(words, tintEffect(colour)), entry });
}

/**
 * The entries the palette offers: one per colour of entries 1 to 255 other
 * than the neutral colour of entry 0, each the lowest entry of its colour, by their group and, in a
 * group, the equally light first, then the darker, then the brighter, each from the mildest to the
 * strongest and round the hues.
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
      TINT_LIGHTS.indexOf(a.effect.light) - TINT_LIGHTS.indexOf(b.effect.light) ||
      Math.abs(a.effect.mean) - Math.abs(b.effect.mean) ||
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

/** `recent` with `entry` put first, the oldest dropped past the row's length. */
export function withRecentTint(recent: readonly number[], entry: number): readonly number[] {
  return [entry, ...recent.filter((other) => other !== entry)].slice(0, RECENT_GROUNDS);
}

/**
 * The grounds „Podgląd na podłożu” offers: the first of `common`, the map's grounds from the commonest,
 * as many as one row holds, with `shown` in the last place where it is not among them.
 */
export function sampleGrounds(common: readonly string[], shown: string): readonly string[] {
  const offered = common.slice(0, TINT_COLUMNS);
  if (offered.includes(shown)) return offered;
  return [...offered.slice(0, TINT_COLUMNS - 1), shown];
}

export interface TintPaletteEvents {
  /** Paint with the table's `entry`. */
  pick(entry: number): void;
  /** Show the swatches on the ground `material`. */
  showOn(material: string): void;
}

export interface TintPalette {
  readonly element: HTMLElement;
  /** Light the swatch of `chosen` and list `recent` under „Ostatnie”. */
  show(chosen: number, recent: readonly number[]): void;
  /** The game's colour table, null when the content has none. */
  setTable(palette: readonly number[] | null): void;
  /** Each ground's colour and texture, as the map's pages give them. */
  setSwatches(swatches: ReadonlyMap<string, GroundSwatch>): void;
  /** Multiply each swatch over the ground `material`, as the game multiplies the lit ground, and offer
   *  it among `common`, the map's grounds from the commonest. Only this changes the swatches' ground. */
  showOn(material: string, common: readonly string[]): void;
  /** The entry the palette offers first, `NO_TINT` before the table is read. */
  first(): number;
}

/**
 * The palette of „Barwa”: the tints painted with last, „Bez barwy”, the ground the swatches are shown
 * on with the map's grounds to change it, and a swatch per colour of the game's table in groups by what
 * it does, each its colour multiplied over that ground, named by what it does with the entry in its
 * tooltip. The table is one for every ground, so the ground changes how a swatch looks and never which
 * swatches there are. The swatches are one tab stop walked with the arrows, the grounds another.
 */
export function createTintPalette(
  words: EditorMessages['terrain'],
  { pick, showOn }: TintPaletteEvents,
): TintPalette {
  const own = words.tint;
  const root = element('div', 'editor-palette editor-tints');
  const recentLine = element('div', 'editor-palette__recent');
  const recentLabel = element('h4', 'editor-terrain__label');
  write(recentLabel, words.palette.recent);
  const recentRow = element('div', 'editor-palette__recent-row');
  const recentEmpty = element('p', 'editor-note');
  write(recentEmpty, own.recentEmpty);
  const none = button('on-button editor-tints__none');
  write(none, own.none);
  setTip(none, own.noneTip);
  none.addEventListener('click', () => pick(NO_TINT));
  recentLine.append(recentLabel, recentRow, recentEmpty, none);
  const sampleLine = element('div', 'editor-tints__sample');
  const sampleLabel = element('h4', 'editor-terrain__label');
  write(sampleLabel, own.sample);
  const sampleName = element('strong', 'editor-tints__shown');
  sampleLine.append(sampleLabel, sampleName);
  setTip(sampleLine, own.sampleTip);
  const sampleRow = element('div', 'editor-palette__swatches editor-tints__grid editor-tints__grounds');
  sampleRow.setAttribute('role', 'group');
  sampleRow.setAttribute('aria-label', own.sample);
  const syncSampleKeys = walkStripWithArrows(sampleRow);
  const list = element('div', 'editor-tints__groups');
  list.setAttribute('role', 'toolbar');
  list.setAttribute('aria-label', own.palette);
  const note = element('p', 'editor-note editor-tints__note');
  root.append(recentLine, sampleLine, sampleRow, list, note);

  let colours: readonly number[] = [];
  let offered: readonly { readonly entry: number; readonly effect: TintEffect }[] = [];
  let grounds: ReadonlyMap<string, GroundSwatch> = new Map();
  let shown = '';
  let offeredGrounds: readonly string[] = [];
  const sampleColour = (): number => grounds.get(shown)?.colour ?? FALLBACK_SAMPLE;
  let chosen = NO_TINT;
  let recent: readonly number[] = [];
  const labelOf = (entry: number): string => tintName(own, colours[entry] ?? 0, entry);
  const paint = (swatch: HTMLElement): void => {
    const entry = Number(swatch.dataset.tint);
    const chip = swatch.firstElementChild;
    if (chip instanceof HTMLElement)
      setColourVar(chip, '--editor-ground', tintedSample(sampleColour(), colours[entry] ?? 0));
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
  const groundChip = (material: string): HTMLButtonElement => {
    const chip = button('editor-swatch editor-swatch--tint');
    chip.dataset.ground = material;
    const label = formatMessage(own.sampleGround, { ground: groundName(words, material) });
    chip.setAttribute('aria-label', label);
    setTip(chip, label);
    chip.append(element('i', 'editor-swatch__chip'));
    chip.addEventListener('click', () => showOn(material));
    return chip;
  };
  /** The grounds' row and every swatch, on the shown ground. */
  const drawSample = (): void => {
    write(sampleName, groundName(words, shown));
    for (const chip of sampleRow.querySelectorAll<HTMLButtonElement>('button'))
      paintSwatch(chip, grounds, shown);
    syncSampleKeys();
    for (const swatch of root.querySelectorAll<HTMLElement>('[data-tint]')) paint(swatch);
  };
  const writeNote = (): void => {
    write(note, own.unavailable);
    setHidden(note, colours.length > 0);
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
    if (held instanceof HTMLElement && held.dataset.tint !== undefined && root.contains(held)) return;
    const all = lines().flat();
    const door = all.find((tile) => tile.dataset.tint === String(chosen)) ?? all[0];
    for (const tile of all) tile.tabIndex = tile === door ? 0 : -1;
  };
  // A swatch the mouse focused leaves the arrows to the map.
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
    setSwatches(next) {
      grounds = next;
      drawSample();
    },
    showOn(material, common) {
      shown = material;
      const offer = sampleGrounds(common, material);
      // The row is made again only for other grounds, so one the keyboard walks keeps the focus.
      if (offer.join() !== offeredGrounds.join()) sampleRow.replaceChildren(...offer.map(groundChip));
      offeredGrounds = offer;
      drawSample();
    },
    first: () => offered[0]?.entry ?? NO_TINT,
  };
}
