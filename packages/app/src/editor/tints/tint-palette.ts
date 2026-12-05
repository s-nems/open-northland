import { NO_TINT } from '@open-northland/editor/terrain';
import {
  button,
  element,
  setAttribute,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage } from '../../i18n/index.js';
import { rovingGrid } from '../controls/grid.js';
import { noteLine } from '../controls/note.js';
import { walkStripWithArrows } from '../controls/walk.js';
import { tintedSample } from '../layers/tints.js';
import '../controls/palette.css';
import { groundName } from '../reading/grounds.js';
import { type GroundSwatch, paintSwatch } from '../view/ground-swatches.js';
import { TINT_GROUPS, type TintEffect, tintName, tintSwatches } from './tint-effect.js';
import './tints.css';

/** The swatches a row of the palette holds. An editor design value. */
const TINT_COLUMNS = 10;
/** The colour a tint swatch is multiplied over where its sample has none: a meadow's. */
const FALLBACK_SAMPLE = 0x6f9a48;
/** The samples the row offers at most, and how far apart in colour (the length between two `0xRRGGBB`
 *  points, per channel 0..255) two must stand to both be offered. Editor design values. */
export const OFFERED_SAMPLES = 8;
const SAMPLE_COLOUR_DISTANCE = 48;
const CHANNEL_MAX = 255;

/**
 * The few samples worth offering of `candidates`, in their order: each differs in colour from every one
 * taken before it, up to {@link OFFERED_SAMPLES}. `pinned` is always among them, the last one giving way.
 * A candidate whose colour is not read yet is not offered.
 */
export function distinctSamples(
  candidates: readonly string[],
  colourOf: (key: string) => number | undefined,
  pinned: string,
): readonly string[] {
  const taken: { key: string; colour: number }[] = [];
  const apart = (a: number, b: number): boolean => {
    const [ar, ag, ab] = [(a >> 16) & CHANNEL_MAX, (a >> 8) & CHANNEL_MAX, a & CHANNEL_MAX];
    const [br, bg, bb] = [(b >> 16) & CHANNEL_MAX, (b >> 8) & CHANNEL_MAX, b & CHANNEL_MAX];
    return Math.hypot(ar - br, ag - bg, ab - bb) >= SAMPLE_COLOUR_DISTANCE;
  };
  for (const key of candidates) {
    if (taken.length === OFFERED_SAMPLES) break;
    const colour = colourOf(key);
    if (colour === undefined || !taken.every((other) => apart(other.colour, colour))) continue;
    taken.push({ key, colour });
  }
  const keys = taken.map(({ key }) => key);
  if (pinned === '' || keys.includes(pinned)) return keys;
  return [pinned, ...keys].slice(0, OFFERED_SAMPLES);
}
/**
 * The grounds „Podgląd na podłożu” may offer: every one of `painted`, the map's grounds `common` first
 * from the commonest, then the rest in `painted`'s order. The row takes the few that differ in colour.
 */
export function sampleGrounds(common: readonly string[], painted: readonly string[]): readonly string[] {
  const onMap = new Set(common);
  return [...common, ...painted.filter((ground) => !onMap.has(ground))];
}

export interface TintPaletteEvents {
  /** Paint with the table's `entry`. */
  pick(entry: number): void;
  /** Show the swatches on the sample `key`: a ground, or a kind of thing. */
  showOn(key: string): void;
}

/** What the swatches are shown on: a ground, or a kind of thing, by its colour and picture. */
export interface TintSample extends GroundSwatch {
  /** False for a standing object, which a tint only darkens or recolours; a ground brightens. */
  readonly brightens?: boolean;
}

/** The palette of a stage that tints things other than ground: its own words for „Bez barwy” and for
 *  the samples, which are kinds of things named by `nameOf`. */
export interface ThingTints {
  readonly noneTip: string;
  readonly sample: string;
  readonly sampleTip: string;
  /** A sample's tip, with `{thing}`. */
  readonly sampleThing: string;
  /** „Próbnik”, which arms the map so the next click on it takes the sample, and its tip. */
  readonly sampler: { readonly tip: string; readonly arm: () => void };
  readonly nameOf: (key: string) => string;
}

export interface TintPalette {
  readonly element: HTMLElement;
  /** Light the swatch of `chosen` and list `recent` under „Ostatnie”. */
  show(chosen: number, recent: readonly number[]): void;
  /** The game's colour table, null when the content has none. */
  setTable(palette: readonly number[] | null): void;
  /** Each sample's colour and picture: a ground's as the map's pages give them, or a thing's. */
  setSwatches(swatches: ReadonlyMap<string, TintSample>): void;
  /** Multiply each swatch over the sample `key`, as the game multiplies the lit ground, and offer the
   *  few of `samples`, the commonest first, that differ in colour to show them on. Only this changes the
   *  swatches' sample. */
  showOn(key: string, samples: readonly string[]): void;
  /** The entry the palette offers first, `NO_TINT` before the table is read. */
  first(): number;
}

/**
 * The palette of „Barwa”: the tints painted with last, „Bez barwy”, the sample the swatches are shown
 * on with a few of the map's grounds, or kinds of `things`, that differ in colour to change it, for
 * `things` „Próbnik”, which takes the next one clicked on the map, and a swatch per colour of the game's
 * table in groups by what it does, each its colour multiplied over that sample, named by what it does
 * with the entry in its tooltip. The table is one for every sample, so the sample changes how a swatch
 * looks and never which swatches there are. The swatches are one tab stop walked with the arrows, the
 * samples another.
 */
export function createTintPalette(
  words: EditorMessages['terrain'],
  { pick, showOn }: TintPaletteEvents,
  things?: ThingTints,
): TintPalette {
  const own = words.tint;
  const root = element(
    'div',
    `editor-palette editor-tints${things === undefined ? '' : ' editor-tints--things'}`,
  );
  const nameOf = (key: string): string => things?.nameOf(key) ?? groundName(words, key);
  const recentLine = element('div', 'editor-palette__recent');
  const recentLabel = element('h4', 'editor-palette__label');
  write(recentLabel, words.palette.recent);
  const recentRow = element('div', 'editor-palette__recent-row');
  const recentEmpty = noteLine(own.recentEmpty);
  const none = button('on-button editor-tints__none');
  write(none, own.none);
  setTip(none, things?.noneTip ?? own.noneTip);
  none.addEventListener('click', () => pick(NO_TINT));
  recentLine.append(recentLabel, recentRow, recentEmpty, none);
  const sampleLine = element('div', 'editor-tints__sample');
  const sampleLabel = element('h4', 'editor-palette__label');
  write(sampleLabel, things?.sample ?? own.sample);
  const sampleName = element('strong', 'editor-tints__shown');
  sampleLine.append(sampleLabel, sampleName);
  if (things !== undefined) {
    const sampler = button('on-button editor-tints__sampler');
    write(sampler, words.sampler.name);
    setTip(sampler, things.sampler.tip);
    sampler.addEventListener('click', () => things.sampler.arm());
    sampleLine.append(sampler);
  }
  setTip(sampleLine, things?.sampleTip ?? own.sampleTip);
  const sampleRow = element('div', 'editor-palette__swatches editor-tints__grid editor-tints__samples');
  sampleRow.setAttribute('role', 'group');
  sampleRow.setAttribute('aria-label', things?.sample ?? own.sample);
  const syncSampleKeys = walkStripWithArrows(sampleRow);
  const list = element('div', 'editor-tints__groups');
  list.setAttribute('role', 'toolbar');
  list.setAttribute('aria-label', own.palette);
  const note = element('p', 'editor-note');
  root.append(recentLine, sampleLine, sampleRow, list, note);

  let colours: readonly number[] = [];
  let offered: readonly { readonly entry: number; readonly effect: TintEffect }[] = [];
  let samples: ReadonlyMap<string, TintSample> = new Map();
  let shown = '';
  let offeredSamples: readonly string[] = [];
  let candidates: readonly string[] = [];
  const sampleColour = (): number => samples.get(shown)?.colour ?? FALLBACK_SAMPLE;
  let chosen = NO_TINT;
  let recent: readonly number[] = [];
  const labelOf = (entry: number): string => tintName(own, colours[entry] ?? 0, entry);
  const paint = (swatch: HTMLElement): void => {
    const entry = Number(swatch.dataset.tint);
    const chip = swatch.firstElementChild;
    if (chip instanceof HTMLElement)
      setColourVar(
        chip,
        '--editor-ground',
        tintedSample(sampleColour(), colours[entry] ?? 0, samples.get(shown)?.brightens ?? true),
      );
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
  const sampleChip = (material: string): HTMLButtonElement => {
    const chip = button('editor-swatch editor-swatch--tint');
    chip.dataset.ground = material;
    const label =
      things === undefined
        ? formatMessage(own.sampleGround, { ground: nameOf(material) })
        : formatMessage(things.sampleThing, { thing: nameOf(material) });
    chip.setAttribute('aria-label', label);
    setTip(chip, label);
    chip.append(element('i', 'editor-swatch__chip'));
    chip.addEventListener('click', () => showOn(material));
    return chip;
  };
  /** The samples' row, a few that differ in colour with the shown one among them, and every swatch on
   *  the shown sample. */
  const drawSample = (): void => {
    const offer = distinctSamples(candidates, (key) => samples.get(key)?.colour, shown);
    // The row is made again only for other samples, so one the keyboard walks keeps the focus.
    if (offer.join() !== offeredSamples.join()) sampleRow.replaceChildren(...offer.map(sampleChip));
    offeredSamples = offer;
    write(sampleName, shown === '' ? '' : nameOf(shown));
    for (const chip of sampleRow.querySelectorAll<HTMLButtonElement>('button'))
      paintSwatch(chip, samples, shown);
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
  rovingGrid(root, lines);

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
        const title = element('h4', 'editor-palette__label');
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
      samples = next;
      drawSample();
    },
    showOn(material, offer) {
      shown = material;
      candidates = offer;
      drawSample();
    },
    first: () => offered[0]?.entry ?? NO_TINT,
  };
}
